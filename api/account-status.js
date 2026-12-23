import { getAdminClient } from "./_supabaseAdmin.js";

// Reports everything the client needs to decide whether to show/hide the
// paywall, without the user having to refresh the page:
//   - isGakuStudent: redeemed a valid invite code at signup (free plan)
//   - isPaid: Stripe checkout.session.completed came in for this account
//     (set by api/stripe-webhook.js) and hasn't been reset by a
//     withdrawal/re-init since
//   - suspended / suspendedUntil: temporarily locked out (e.g. the
//     3rd-device sharing-suspicion rule), see api/device-check.js
//
// Replaces the old check-gaku-student.js (same request shape) so existing
// callers only need their response-field expectations updated.
//
// Also enforces the 7-day free trial server-side: 7 days after
// trial_started_at (set once, at signup — see api/create-profile.js), a
// non-paid, non-GAKU-student account is reported as trialExpired and the
// client hard-locks to the payment screen, on any device, even after a
// reinstall. The one-time "bonus week" was removed on 2026-12-23. It is only
// still honored for accounts that were already inside it, or that had been
// emailed a promise of one more week (tutorial_announcement_emails_sent).
// The tutorial_grace_started_at column now records when an account first hit
// the payment screen. A further 7-day grace period is given after that before
// we wipe the account's study data (assigned_vocab + migration_bridge), so
// GRACE_DAYS must stay in sync with the "1 week" wording in the app.
// The wipe only ever runs once per account (guarded by data_reset_at).
// Accounts given to Apple / Google reviewers (see /areas notes). Never expire, never trial-locked.
const REVIEW_ACCOUNT_EMAILS = ["store.review@seitojapanese.online"];
const TRIAL_DAYS = 7;
const TUTORIAL_GRACE_DAYS = 7; // length of the old bonus week (only for the accounts described above)
const BONUS_REMOVED_AT = new Date("2026-12-23T01:00:00Z"); // bonus weeks started before this run to the end
const GRACE_DAYS = 7; // additional 7 days after the payment screen appears before data is wiped

// First-session funnel logging (see logFunnel in GakuApp.jsx). Each step is
// recorded at most once per account in trial_funnel_events (first_at = when
// the student first reached it), so "where do they stop on day 1" can be read
// straight from SQL. Whitelisted so a client can't fill the table with
// arbitrary strings. Kept in this file because the Vercel function limit
// (12) is already reached.
const FUNNEL_STEPS = new Set([
  "firstwin_shown", "first_win_revealed", "first_win_done",
  "firstquiz_shown", "quiz_sample_clicked", "quiz_generated", "quiz_answered", "quiz_finished", "quiz_skipped",
  "readerstep_shown", "reader_clicked", "reader_later",
  "remind_shown", "remind_set", "remind_skipped",
  "install_shown", "install_clicked", "install_skipped",
  "completeProfile_shown", "profile_completed", "profile_skipped",
  "dashboard_shown",
  "tutorial_shown", "tutorial_skipped", "tutorial_finished",
  // First-goal question (2026-12-07): which feature a new student picks first, or "later".
  "firstgoal_shown", "firstgoal_later", "firstgoal_writing", "firstgoal_reading", "firstgoal_vocabulary",
  "firstgoal_conversation", "firstgoal_pronunciation", "firstgoal_content", "firstgoal_schedule",
  "tab_schedule", "tab_vocabulary", "tab_subtitles", "tab_resources", "tab_milestones",
  "lesson_bridge_shown", "lesson_bridge_clicked",
  "progress_check_started", "progress_check_done", "progress_retake_done", "progress_nudge_clicked",
  // First-steps checklist (2026-11-21): did the new student actually do something real?
  "first_steps_shown", "first_steps_done", "first_content", "first_word",
]);

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
  try {
    const { userId, funnelStep, device, crashReport } = req.body || {};
    // Client-side crash report (see src/crashReport.js): just log it so it shows up in Vercel runtime
    // logs as "[client-crash]". No userId needed (the student may not even be logged in).
    if (crashReport && typeof crashReport === "object") {
      try {
        const cut = (v, n) => String(v == null ? "" : v).slice(0, n);
        console.error("[client-crash]", JSON.stringify({
          where: cut(crashReport.where, 40), message: cut(crashReport.message, 300),
          email: cut(crashReport.email, 120), userId: cut(crashReport.userId, 60),
          url: cut(crashReport.url, 80), native: !!crashReport.native, ua: cut(crashReport.ua, 300),
          stack: cut(crashReport.stack, 900), component: cut(crashReport.component, 500),
        }));
      } catch {}
      return res.status(200).json({ ok: true });
    }
    if (!userId) return res.status(400).json({ error: "userId is required" });

    const supabase = getAdminClient();

    // Funnel-step log call: record once and return — no status work needed.
    if (funnelStep !== undefined) {
      if (!FUNNEL_STEPS.has(String(funnelStep))) return res.status(400).json({ error: "unknown step" });
      const { error: funnelErr } = await supabase
        .from("trial_funnel_events")
        .upsert(
          { user_id: userId, step: String(funnelStep), device: device === "mobile" || device === "desktop" ? device : null },
          { onConflict: "user_id,step", ignoreDuplicates: true }
        );
      if (funnelErr) console.error("[account-status] funnel log failed:", funnelErr.message);
      return res.status(200).json({ ok: !funnelErr });
    }
    const { data, error } = await supabase
      .from("profiles")
      .select("is_gaku_student, is_paid, paid_plan, suspended_until, trial_started_at, data_reset_at, tutorial_grace_started_at")
      .eq("id", userId)
      .maybeSingle();

    if (error) return res.status(500).json({ error: error.message });

    const suspendedUntil = data?.suspended_until || null;
    const suspended = !!(suspendedUntil && new Date(suspendedUntil) > new Date());
    let isGakuStudent = !!data?.is_gaku_student;
    const isPaid = !!data?.is_paid;

    // Safety net: profiles.is_gaku_student can end up out of sync with reality
    // (e.g. the redeem step failed/raced during signup). A GAKU student must
    // NEVER see the paywall, so before trusting the flag, fall back to
    // checking whether this account's own email matches a registered invite
    // code — and if so, self-heal the profile row so this only has to run once.
    if (!isGakuStudent) {
      const { data: userData } = await supabase.auth.admin.getUserById(userId);
      const userEmail = userData?.user?.email?.trim().toLowerCase();
      // App Store / Google Play reviewer accounts: always full access, never locked by the trial.
      if (userEmail && REVIEW_ACCOUNT_EMAILS.includes(userEmail)) {
        isGakuStudent = true;
        await supabase.from("profiles").upsert({ id: userId, is_gaku_student: true });
      } else if (userEmail) {
        const { data: invites } = await supabase
          .from("invite_codes")
          .select("id")
          .eq("student_email", userEmail)
          .limit(1);
        if (invites && invites.length > 0) {
          isGakuStudent = true;
          await supabase.from("profiles").upsert({ id: userId, is_gaku_student: true });
        }
      }
    }

    // Paid plans stay hidden on the payment screen until the student has answered "Yes" to
    // "Would like to choose the cheaper plan for GAKU?" on trial-lesson.html (recorded by
    // policy-agreement.js action unlock_paid_plans, keyed by email).
    let plansUnlocked = false;
    // App Review accounts keep full access, but the store app still shows them the subscription
    // plans (App Review must be able to reach and test the in-app purchases).
    let isReviewAccount = false;
    try {
      const { data: uData } = await supabase.auth.admin.getUserById(userId);
      const uEmail = uData?.user?.email?.trim().toLowerCase();
      isReviewAccount = !!uEmail && REVIEW_ACCOUNT_EMAILS.includes(uEmail);
      if (uEmail) {
        const { data: unlockRows } = await supabase
          .from("paid_plans_unlock").select("email").eq("email", uEmail).limit(1);
        plansUnlocked = !!(unlockRows && unlockRows.length > 0);
      }
    } catch (unlockErr) {
      console.error("[account-status] plans unlock lookup failed:", unlockErr.message);
    }

    const trialStartedAt = data?.trial_started_at ? new Date(data.trial_started_at) : null;
    const daysSinceTrial = trialStartedAt ? (Date.now() - trialStartedAt.getTime()) / 86400000 : null;
    const pastTrial = daysSinceTrial !== null && daysSinceTrial >= TRIAL_DAYS;

    // Record the first moment an unpaid, non-GAKU account is past its 7 days.
    // Stamped once and never touched again. The data-wipe countdown starts here,
    // so someone returning after months still gets a week on the payment screen.
    let tutorialGraceStartedAt = data?.tutorial_grace_started_at ? new Date(data.tutorial_grace_started_at) : null;
    const unpaidPastTrial = !isPaid && !isGakuStudent && pastTrial;
    let hasBonus = !!tutorialGraceStartedAt && tutorialGraceStartedAt < BONUS_REMOVED_AT;
    if (unpaidPastTrial && !hasBonus) {
      // Keep the promise made by email: these accounts still get their extra week.
      try {
        const { data: uData } = await supabase.auth.admin.getUserById(userId);
        const uEmail = uData?.user?.email?.trim().toLowerCase();
        if (uEmail) {
          const { data: sentRows } = await supabase
            .from("tutorial_announcement_emails_sent").select("email").eq("email", uEmail).limit(1);
          hasBonus = !!(sentRows && sentRows.length > 0);
        }
      } catch (promiseErr) {
        console.error("[account-status] bonus promise lookup failed:", promiseErr.message);
      }
    }
    if (unpaidPastTrial && !tutorialGraceStartedAt) {
      tutorialGraceStartedAt = new Date();
      try {
        await supabase.from("profiles").update({ tutorial_grace_started_at: tutorialGraceStartedAt.toISOString() }).eq("id", userId);
      } catch (stampErr) {
        console.error("[account-status] failed to record payment screen start:", stampErr.message);
      }
    }
    const daysSinceTutorialGrace = tutorialGraceStartedAt ? (Date.now() - tutorialGraceStartedAt.getTime()) / 86400000 : null;
    const inTutorialGraceWeek = hasBonus && daysSinceTutorialGrace !== null && daysSinceTutorialGrace < TUTORIAL_GRACE_DAYS;
    // Seito-forced "trial ended" lock (table forced_trial_end, keyed by email, no expiry).
    // Stays locked until the row is deleted by hand (e.g. after the student asks for a code
    // or pays). A paid account is never locked. Also applies if they later redeem a code.
    let forcedTrialEnd = false;
    try {
      const { data: fUser } = await supabase.auth.admin.getUserById(userId);
      const fEmail = fUser?.user?.email?.trim().toLowerCase();
      if (fEmail) {
        const { data: fRows } = await supabase.from("forced_trial_end").select("email").eq("email", fEmail).limit(1);
        forcedTrialEnd = !!(fRows && fRows.length > 0) && !isPaid;
      }
    } catch (forcedErr) {
      console.error("[account-status] forced lock lookup failed:", forcedErr.message);
    }
    const trialExpired = forcedTrialEnd || (!isPaid && !isGakuStudent && pastTrial && !inTutorialGraceWeek);
    const daysUntilTrialEnds = daysSinceTrial !== null && !pastTrial ? Math.max(0, Math.ceil(TRIAL_DAYS - daysSinceTrial)) : null;
    // Days left in the bonus Tutorial week (null once it's over/not applicable) —
    // lets the client show a "your bonus week is ending" banner, mirroring the
    // existing daysUntilTrialEnds one for the original 7-day trial.
    const tutorialGraceDaysLeft = inTutorialGraceWeek ? Math.max(0, Math.ceil(TUTORIAL_GRACE_DAYS - daysSinceTutorialGrace)) : null;

    // Daily engagement ping: this endpoint is already polled every ~4s while
    // the app is open, so it doubles as a free "was this account active
    // today" signal. One upsert row per (user, calendar day) — cheap no-op
    // on repeat calls the same day. Used for two things:
    //  1. The daily cron in api/admin-withdrawal.js reads it (filtered to
    //     trial-only accounts there) to spot engaged-but-hasn't-converted
    //     trial students and offer them a free lesson consultation, and to
    //     send re-engagement/trial-ending reminder emails.
    //  2. streakDays below, computed for every account (paid/GAKU included)
    //     so the dashboard can show a consecutive-day streak to everyone,
    //     not just trial students.
    // Previously gated to trial-only accounts; now pings for every account
    // that has a trial_started_at (i.e. every account, since that's set at
    // signup for everyone) so the streak feature works app-wide.
    if (trialStartedAt) {
      const today = new Date().toISOString().slice(0, 10);
      try {
        const { error: pingErr } = await supabase
          .from("trial_engagement_days")
          .upsert(
            { user_id: userId, day: today, last_ping_at: new Date().toISOString() },
            { onConflict: "user_id,day" }
          );
        if (pingErr) console.error("[account-status] engagement ping failed:", pingErr.message);
      } catch (pingErr) {
        console.error("[account-status] engagement ping threw:", pingErr.message);
      }
    }

    // Consecutive-day streak (today or yesterday counts as "current", so a
    // student who hasn't opened the app yet today doesn't see their streak
    // reset to 0 the moment midnight passes). Looks back at most 60 days.
    let streakDays = 0;
    try {
      const { data: recentDays } = await supabase
        .from("trial_engagement_days")
        .select("day")
        .eq("user_id", userId)
        .order("day", { ascending: false })
        .limit(60);
      const daySet = new Set((recentDays || []).map(r => r.day));
      const cursor = new Date();
      // If today has no ping yet, start counting from yesterday instead —
      // otherwise a student who is about to open the app right now would
      // briefly see yesterday's streak drop to 0 first.
      if (!daySet.has(cursor.toISOString().slice(0, 10))) cursor.setDate(cursor.getDate() - 1);
      while (daySet.has(cursor.toISOString().slice(0, 10))) {
        streakDays += 1;
        cursor.setDate(cursor.getDate() - 1);
      }
    } catch (streakErr) {
      console.error("[account-status] streak calculation failed:", streakErr.message);
    }

    // Has this account ever used the GAKU Reader Chrome extension? (Reader
    // logs user_id into reader_install_log once the student logs in there.)
    // The dashboard uses this to decide whether to promote the extension.
    let readerInstalled = false;
    try {
      const { data: readerRows } = await supabase
        .from("reader_install_log")
        .select("instance_id")
        .eq("user_id", userId)
        .limit(1);
      readerInstalled = !!(readerRows && readerRows.length > 0);
    } catch (readerErr) {
      console.error("[account-status] reader lookup failed:", readerErr.message);
    }

    let dataWasReset = false;
    // Wipe once GRACE_DAYS have passed since the payment screen actually
    // started showing (after the bonus week, for the accounts that had one).
    const effectiveLockAt = tutorialGraceStartedAt
      ? new Date(tutorialGraceStartedAt.getTime() + (hasBonus ? TUTORIAL_GRACE_DAYS * 86400000 : 0))
      : (trialStartedAt ? new Date(trialStartedAt.getTime() + TRIAL_DAYS * 86400000) : null);
    const daysSinceLocked = effectiveLockAt ? (Date.now() - effectiveLockAt.getTime()) / 86400000 : null;
    if (!isPaid && !isGakuStudent && !data?.data_reset_at && daysSinceLocked !== null && daysSinceLocked >= GRACE_DAYS) {
      try {
        await supabase.from("assigned_vocab").delete().eq("student_id", userId);
        await supabase.from("migration_bridge").delete().eq("user_id", userId);
        await supabase.from("profiles").update({ data_reset_at: new Date().toISOString() }).eq("id", userId);
        dataWasReset = true;
      } catch (wipeErr) {
        console.error("Trial data-reset wipe failed:", wipeErr.message);
      }
    }

    // 1ヶ月以上の欠席でSeitoが承認した一時停止。通常の有料プランに入れば解除扱い。
    // 列がまだ無くてもアプリ全体が止まらないよう、別クエリ+try/catchで読む。
    let absenceSuspended = false;
    try {
      const { data: abs, error: absErr } = await supabase.from("profiles").select("absence_suspended_at").eq("id", userId).maybeSingle();
      // absence_suspended_at が未来の日時なら「その時刻から停止」の予約(まだ停止しない)。
      if (!absErr && abs?.absence_suspended_at && new Date(abs.absence_suspended_at) <= new Date() && !isPaid) absenceSuspended = true;
    } catch {}

    return res.status(200).json({
      absenceSuspended,
      isGakuStudent: forcedTrialEnd ? false : isGakuStudent, // forced-lock accounts never skip the lock
      isPaid,
      paidPlan: data?.paid_plan || null,
      suspended,
      suspendedUntil,
      trialExpired,
      daysUntilTrialEnds,
      tutorialGraceDaysLeft,
      dataWasReset,
      streakDays,
      readerInstalled,
      plansUnlocked,
      isReviewAccount,
    });
  } catch (e) {
    return res.status(500).json({ error: e.message });
  }
}
