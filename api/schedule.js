import { getAdminClient, ADMIN_EMAIL } from "./_supabaseAdmin.js";
import { sendEmail } from "./_resend.js";
import { assessLongAbsence, SUSPEND_EMAIL_SUBJECT, suspendEmailHtml, computeAbsenceMonths, nameTokens, ABSENCE_COUNT_START, ABSENCE_MONTHS_THRESHOLD } from "./_absence.js";

// api/schedule.js — レッスン予約・ウェイトリスト機能を1ファイルに集約
// (admin-withdrawal.js と同じ理由: Vercel Hobbyプランの12関数制限を超えないため)
//
// ---- 生徒向け（secret不要） ----
// POST { action: "public-availability", fromDate, toDate }
//   → 指定期間の空き/埋まり状況だけを返す（生徒名・理由は非公開）
// POST { action: "submit-waitlist", studentName, studentEmail, planKey, studentTimezone,
//         option1Date, option1Time, option2Date, option2Time, option3Date, option3Time }
//   → ウェイトリストに登録し、先生宛に通知メールを送る
//
// ---- 先生向け（secret必須） ----
// POST { secret, action: "list-waitlist" }
// POST { secret, action: "list-availability", fromDate, toDate }  → label込みで全件返す
// POST { secret, action: "block-slot", date, time, durationMinutes, label }
// POST { secret, action: "unblock-slot", date, time }
// POST { secret, action: "add-official-booking", date, time, durationMinutes, officialStudentId, label }
// POST { secret, action: "confirm-booking", waitlistId, chosenOption (1|2|3), stripeLink }
//   → その希望日時で確定 → teacher_availability に booked 追加 → 生徒にメール
// POST { secret, action: "reject-waitlist", waitlistId }
//   → どの希望も合わなかった場合。生徒に「空き枠なし」メールを送る
// POST { secret, action: "list-official-students" }
// POST { secret, action: "add-official-student", name, email, notes, whatsapp? }
// POST { secret, action: "update-official-student", id, name, email?, notes?, whatsapp? }
//   → 既存のOfficial Studentの名前（・メール・メモ）を更新
// POST { secret, action: "suspend-gaku-master", email, requestId? }  → 1ヶ月以上の欠席でSeitoが承認した生徒のGAKU Master利用を一時停止し、英文メールで通知
// POST { secret, action: "list-suspended-gaku-master" }  → 現在GAKU Master停止中の生徒一覧(管理画面の「利用再開」ボタン用)
// POST { secret, action: "resume-gaku-master", email }  → 停止を解除(正規プラン加入、または3回授業を再受講した場合)
// POST { secret, action: "reschedule-booking", id, newDate, newTime, notifyStudent }  → 予約の種類(Free Trial/Official/Waitlist)を問わず日時変更
// POST { secret, action: "cancel-booking", id, notifyStudent }  → 予約をキャンセルして枠を空ける(記録は cancellation_requests)
// POST { secret, action: "set-zoom-link", ids: [teacher_availability.id, ...], zoomLink }
//   → 選択した確定済み予約(複数可)に同じZoomリンクを一括登録
// POST { secret, action: "send-lesson-reminders" }
//   → レッスン開始の約25〜40分前で、zoom_link登録済み・reminder未送信の予約に
//     リマインドメールを送信（外部cronサービスから10分おきに呼び出す想定）
// POST { secret, action: "list-cancellation-requests" }
//   → cancel-reschedule.html経由のキャンセル・リスケ申請を新しい順に全件返す
//     （api/policy-agreement.jsが受付時にメール一致で予約枠を自動解放し、その結果も含む）
// POST { secret, action: "acknowledge-cancellation-request", id }
//   → 申請を「確認済み」にする（admin-schedule.htmlの一覧から消える）
// POST { secret, action: "create-backup", label? }
//   → 全生徒の学習データ(profiles/migration_bridge/assigned_vocab等)を1つのスナップショットとして
//     student_data_backups に保存（データ初期化・退学処理の前にSeitoがボタン1つで実行）
// POST { secret, action: "list-backups" }  → バックアップ履歴（中身は含まない）
// POST { secret, action: "download-backup", id }  → 指定バックアップのJSON全体（管理画面のダウンロード用）

function requireAdmin(body) {
  return body.secret && body.secret === process.env.ADMIN_SECRET;
}

// ---------- 生徒向け ----------

async function handlePublicAvailability(supabase, body, res) {
  const { fromDate, toDate } = body;
  if (!fromDate || !toDate) return res.status(400).json({ error: "fromDate and toDate are required" });

  const { data, error } = await supabase
    .from("teacher_availability")
    .select("lesson_date, start_time, duration_minutes, status")
    .gte("lesson_date", fromDate)
    .lte("lesson_date", toDate);
  if (error) return res.status(500).json({ error: error.message });

  // 生徒には status と時間だけ返す（label/生徒名などは一切含めない）
  const slots = (data || []).map((r) => ({
    date: r.lesson_date,
    time: r.start_time,
    durationMinutes: r.duration_minutes,
    status: r.status, // 'booked' or 'blocked' → フロント側で赤表示。それ以外の時間帯は緑（空き）
  }));
  return res.status(200).json({ timezone: "Asia/Tokyo", slots });
}

async function handleSubmitWaitlist(supabase, body, res) {
  const {
    studentName, studentEmail, planKey, studentTimezone,
    option1Date, option1Time, option2Date, option2Time, option3Date, option3Time,
    course, location, levels,
  } = body;

  if (!studentName || !studentEmail || !option1Date || !option1Time) {
    return res.status(400).json({ error: "studentName, studentEmail, option1Date/Time are required" });
  }

  const { data, error } = await supabase
    .from("waitlist_requests")
    .insert({
      student_name: studentName,
      student_email: studentEmail.trim().toLowerCase(),
      plan_key: planKey || null,
      student_timezone: studentTimezone || "Asia/Tokyo",
      option1_date: option1Date, option1_time: option1Time,
      option2_date: option2Date || null, option2_time: option2Time || null,
      option3_date: option3Date || null, option3_time: option3Time || null,
      status: "pending",
      course: course || null,
      student_location: location || null,
      current_levels: Array.isArray(levels) && levels.length ? levels : null,
    })
    .select()
    .single();
  if (error) return res.status(500).json({ error: error.message });

  // 先生に通知（先生側は常にJSTで確認するので、そのままJSTの日時を載せる）
  try {
    await sendEmail({
      to: ADMIN_EMAIL,
      subject: `【GAKU】新しい予約待ちリクエスト: ${studentName}`,
      html: `
        <p>${studentName} さん（${studentEmail}）からレッスン予約のウェイトリスト申請がありました。</p>
        <p>First option: ${option1Date} ${option1Time}<br/>
        Second option: ${option2Date || "-"} ${option2Time || ""}<br/>
        Third option: ${option3Date || "-"} ${option3Time || ""}</p>
        <p>管理画面(admin-schedule.html)から確認・確定してください。</p>
      `,
    });
  } catch (e) {
    console.error("Failed to send waitlist notification email:", e.message);
  }

  return res.status(200).json({ ok: true, id: data.id });
}

// ---------- Official Student本人向け（ログイン必須） ----------
// POST { action: "my-lessons" } + header Authorization: Bearer <Supabase access token>
// 誰の予約を返すかは、検証済みトークンのメールだけで決める。bodyの値は一切使わない。
async function handleMyLessons(supabase, req, res) {
  res.setHeader("Cache-Control", "no-store");
  const token = String(req.headers?.authorization || "").replace(/^Bearer\s+/i, "");
  if (!token) return res.status(401).json({ error: "Not signed in." });
  const { data: u, error: uErr } = await supabase.auth.getUser(token);
  const user = u?.user;
  const email = String(user?.email || "").trim().toLowerCase();
  if (uErr || !email) return res.status(401).json({ error: "Invalid session." });

  const { data: all, error: sErr } = await supabase.from("official_students").select("id, name, email, timezone");
  if (sErr) return res.status(500).json({ error: "Could not load lessons." });
  const mine = (all || []).filter((s) => String(s.email || "").trim().toLowerCase() === email);
  if (mine.length === 0 || user.app_metadata?.is_guest === true) return res.status(200).json({ official: false });

  // 名簿のメールに加えて、そのメール宛ての招待コードをこのアカウントが使っていることが条件。
  // コードを知っている本人の証明になるので、他人がメールアドレスだけで登録しても見えない。
  const { data: codes, error: cErr } = await supabase.from("invite_codes").select("student_email").eq("used_by", user.id);
  if (cErr) return res.status(500).json({ error: "Could not load lessons." });
  if (!(codes || []).some((c) => String(c.student_email || "").trim().toLowerCase() === email)) {
    return res.status(200).json({ official: false });
  }

  const today = new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10); // 日本時間
  const { data: slots, error } = await supabase
    .from("teacher_availability")
    .select("lesson_date, start_time, duration_minutes")
    .in("official_student_id", mine.map((s) => s.id))
    .eq("status", "booked")
    .gte("lesson_date", today)
    .order("lesson_date")
    .order("start_time");
  if (error) return res.status(500).json({ error: "Could not load lessons." });

  // label・zoom_linkなどは返さない
  return res.status(200).json({
    official: true,
    name: mine[0].name,
    email,
    timezone: mine[0].timezone || null,
    lessons: (slots || []).map((r) => ({ date: r.lesson_date, time: r.start_time.slice(0, 5), durationMinutes: r.duration_minutes })),
  });
}

// ---------- 先生向け ----------

async function handleListWaitlist(supabase, res) {
  const { data, error } = await supabase
    .from("waitlist_requests")
    .select("*")
    .order("created_at", { ascending: true });
  if (error) return res.status(500).json({ error: error.message });
  return res.status(200).json({ requests: data || [] });
}

async function handleListAvailability(supabase, body, res) {
  const { fromDate, toDate } = body;
  let query = supabase.from("teacher_availability").select("*").order("lesson_date").order("start_time");
  if (fromDate) query = query.gte("lesson_date", fromDate);
  if (toDate) query = query.lte("lesson_date", toDate);
  const { data, error } = await query;
  if (error) return res.status(500).json({ error: error.message });

  const slots = data || [];
  const officialIds = [...new Set(slots.filter((s) => s.official_student_id).map((s) => s.official_student_id))];
  const waitlistIds = [...new Set(slots.filter((s) => s.waitlist_request_id).map((s) => s.waitlist_request_id))];
  const trialIds = [...new Set(slots.filter((s) => s.trial_lesson_request_id).map((s) => s.trial_lesson_request_id))];

  const officialMap = {};
  const officialWhatsappMap = {};
  const officialEmailMap = {};
  if (officialIds.length > 0) {
    const { data: rows } = await supabase.from("official_students").select("id, name, email, whatsapp").in("id", officialIds);
    (rows || []).forEach((r) => { officialMap[r.id] = r.name; officialEmailMap[r.id] = r.email || null; officialWhatsappMap[r.id] = r.whatsapp || null; });
  }
  const waitlistMap = {};
  const waitlistEmailMap = {};
  if (waitlistIds.length > 0) {
    const { data: rows } = await supabase.from("waitlist_requests").select("id, student_name, student_email").in("id", waitlistIds);
    (rows || []).forEach((r) => { waitlistMap[r.id] = r.student_name; waitlistEmailMap[r.id] = r.student_email || null; });
  }
  const trialMap = {};
  const trialEmailMap = {};
  if (trialIds.length > 0) {
    const { data: rows } = await supabase.from("trial_lesson_requests").select("id, full_name, email").in("id", trialIds);
    (rows || []).forEach((r) => { trialMap[r.id] = r.full_name; trialEmailMap[r.id] = r.email || null; });
  }

  const withNames = slots.map((s) => ({
    ...s,
    student_name:
      (s.official_student_id && officialMap[s.official_student_id]) ||
      (s.waitlist_request_id && waitlistMap[s.waitlist_request_id]) ||
      (s.trial_lesson_request_id && trialMap[s.trial_lesson_request_id]) ||
      null,
    student_email:
      (s.official_student_id && officialEmailMap[s.official_student_id]) ||
      (s.waitlist_request_id && waitlistEmailMap[s.waitlist_request_id]) ||
      (s.trial_lesson_request_id && trialEmailMap[s.trial_lesson_request_id]) ||
      null,
    student_whatsapp: (s.official_student_id && officialWhatsappMap[s.official_student_id]) || null,
  }));

  return res.status(200).json({ slots: withNames });
}

async function handleBlockSlot(supabase, body, res) {
  const { date, time, durationMinutes, label } = body;
  if (!date || !time) return res.status(400).json({ error: "date and time are required" });
  const { error } = await supabase.from("teacher_availability").upsert(
    { lesson_date: date, start_time: time, duration_minutes: durationMinutes || 60, status: "blocked", label: label || null, source: "manual" },
    { onConflict: "lesson_date,start_time" }
  );
  if (error) return res.status(500).json({ error: error.message });
  return res.status(200).json({ ok: true });
}

async function handleUnblockSlot(supabase, body, res) {
  const { date, time } = body;
  if (!date || !time) return res.status(400).json({ error: "date and time are required" });
  const { error } = await supabase.from("teacher_availability").delete().eq("lesson_date", date).eq("start_time", time);
  if (error) return res.status(500).json({ error: error.message });
  return res.status(200).json({ ok: true });
}

async function handleAddOfficialBooking(supabase, body, res) {
  const { date, time, durationMinutes, officialStudentId, label } = body;
  if (!date || !time) return res.status(400).json({ error: "date and time are required" });
  const { error } = await supabase.from("teacher_availability").upsert(
    {
      lesson_date: date, start_time: time, duration_minutes: durationMinutes || 60,
      status: "booked", source: "official", official_student_id: officialStudentId || null, label: label || null,
    },
    { onConflict: "lesson_date,start_time" }
  );
  if (error) return res.status(500).json({ error: error.message });

  // 予約確定と同時に、生徒へ日本時間＋（登録済みなら）現地時間入りの確認メールを送る
  // 送信の成否は管理画面に返す（以前は失敗してもサーバーのログに残るだけで、Seitoには分からなかった）
  let emailed = false;
  let emailMessageId = null;
  let emailError = null;
  if (officialStudentId) {
    try {
      const { data: student } = await supabase
        .from("official_students")
        .select("name, email, timezone")
        .eq("id", officialStudentId)
        .maybeSingle();
      if (student && student.email) {
        const result = await sendEmail({
          to: student.email,
          subject: "Your GAKU lesson time is confirmed!",
          html: `
            <p>Hi ${student.name},</p>
            <p>Your lesson has been scheduled for ${lessonTimeLine(date, time.length === 5 ? time + ":00" : time, student.timezone)}.</p>
            <p>See you then!<br/>GAKU Online Japanese</p>
          `,
        });
        emailed = !(result && result.skipped);
        emailMessageId = (result && result.messageId) || null;
      } else {
        emailError = "この生徒のメールアドレスが未登録のため、確認メールは送っていません。";
      }
    } catch (e) {
      console.error("Failed to send official booking confirmation email:", e.message);
      emailError = e.message;
    }
  }

  return res.status(200).json({ ok: true, emailed, emailMessageId, emailError });
}

// 管理画面の「📧 今すぐ送信」ボタン用。時間枠(開始45分前〜)に関係なく、Zoomリンク入りの案内メールを今すぐ1通送る。
// 返り値の emailMessageId は Brevo の送信ログ(Transactional → Logs)で検索できるID。
// 自動リマインドと二重にならないよう、reminder_sent_at が未設定なら同時に立てる。
async function handleSendNoticeNow(supabase, body, res) {
  const { id } = body;
  if (!id) return res.status(400).json({ error: "id is required" });

  const { data: slot, error } = await supabase.from("teacher_availability").select("*").eq("id", id).maybeSingle();
  if (error) return res.status(500).json({ error: error.message });
  if (!slot) return res.status(404).json({ error: "予約が見つかりません" });
  if (slot.status !== "booked") return res.status(400).json({ error: "確定済みの予約ではありません" });
  if (!slot.zoom_link) return res.status(400).json({ error: "先にZoomリンクを登録してください" });

  let name = slot.label || "there";
  let email = null;
  let tz = null;
  if (slot.official_student_id) {
    const { data } = await supabase.from("official_students").select("name, email, timezone").eq("id", slot.official_student_id).maybeSingle();
    if (data) { name = data.name; email = data.email; tz = data.timezone; }
  } else if (slot.waitlist_request_id) {
    const { data } = await supabase.from("waitlist_requests").select("student_name, student_email, student_timezone").eq("id", slot.waitlist_request_id).maybeSingle();
    if (data) { name = data.student_name; email = data.student_email; tz = data.student_timezone; }
  } else if (slot.trial_lesson_request_id) {
    const { data } = await supabase.from("trial_lesson_requests").select("full_name, email, timezone_used").eq("id", slot.trial_lesson_request_id).maybeSingle();
    if (data) { name = data.full_name; email = data.email; tz = data.timezone_used; }
  }
  if (!email) return res.status(400).json({ error: "この予約には生徒のメールアドレスが紐づいていません" });

  try {
    const result = await sendEmail({
      to: email,
      replyTo: ADMIN_EMAIL,
      subject: "Your GAKU lesson link",
      html: `
        <p>Hi ${name},</p>
        <p>Here is the link for your lesson at ${lessonTimeLine(slot.lesson_date, slot.start_time, tz)}.</p>
        <p>Please join using this link:</p>
        <p><a href="${slot.zoom_link}">${slot.zoom_link}</a></p>
        <p>See you soon!<br/>GAKU Online Japanese</p>
      `,
    });
    if (result && result.skipped) return res.status(400).json({ error: "送信先が無効のため送信しませんでした" });
    if (!slot.reminder_sent_at) {
      await supabase.from("teacher_availability").update({ reminder_sent_at: new Date().toISOString() }).eq("id", id).is("reminder_sent_at", null);
    }
    return res.status(200).json({ ok: true, to: email, emailMessageId: (result && result.messageId) || null });
  } catch (e) {
    return res.status(502).json({ error: `送信に失敗しました: ${e.message}`, to: email });
  }
}

async function handleConfirmBooking(supabase, body, res) {
  const { waitlistId, chosenOption, stripeLink } = body;
  if (!waitlistId || ![1, 2, 3].includes(Number(chosenOption))) {
    return res.status(400).json({ error: "waitlistId and chosenOption (1|2|3) are required" });
  }
  const { data: wl, error: findErr } = await supabase.from("waitlist_requests").select("*").eq("id", waitlistId).maybeSingle();
  if (findErr) return res.status(500).json({ error: findErr.message });
  if (!wl) return res.status(404).json({ error: "Waitlist request not found" });

  const date = wl[`option${chosenOption}_date`];
  const time = wl[`option${chosenOption}_time`];
  if (!date || !time) return res.status(400).json({ error: "That option was not provided by the student" });

  const { error: slotErr } = await supabase.from("teacher_availability").insert({
    lesson_date: date, start_time: time, duration_minutes: 60, status: "booked",
    source: "waitlist", waitlist_request_id: waitlistId, label: wl.student_name,
  });
  if (slotErr) return res.status(500).json({ error: slotErr.message });

  const { error: updateErr } = await supabase
    .from("waitlist_requests")
    .update({ status: "confirmed", confirmed_date: date, confirmed_time: time, stripe_link: stripeLink || null, updated_at: new Date().toISOString() })
    .eq("id", waitlistId);
  if (updateErr) return res.status(500).json({ error: updateErr.message });

  try {
    await sendEmail({
      to: wl.student_email,
      subject: "Your GAKU lesson time is confirmed!",
      html: `
        <p>Hi ${wl.student_name},</p>
        <p>Great news — your lesson has been scheduled for ${lessonTimeLine(date, time.length === 5 ? time + ":00" : time, wl.student_timezone)}.</p>
        <p>Please complete your payment to secure this slot:</p>
        <p><a href="${stripeLink || "https://www.seitojapanese.online/"}">Complete payment</a></p>
        <p>Thank you!<br/>GAKU Online Japanese</p>
      `,
    });
  } catch (e) {
    console.error("Failed to send confirmation email:", e.message);
  }

  return res.status(200).json({ ok: true, confirmedDate: date, confirmedTime: time });
}

async function handleRejectWaitlist(supabase, body, res) {
  const { waitlistId } = body;
  if (!waitlistId) return res.status(400).json({ error: "waitlistId is required" });
  const { data: wl, error: findErr } = await supabase.from("waitlist_requests").select("*").eq("id", waitlistId).maybeSingle();
  if (findErr) return res.status(500).json({ error: findErr.message });
  if (!wl) return res.status(404).json({ error: "Waitlist request not found" });

  const { error } = await supabase
    .from("waitlist_requests")
    .update({ status: "no_availability", updated_at: new Date().toISOString() })
    .eq("id", waitlistId);
  if (error) return res.status(500).json({ error: error.message });

  try {
    await sendEmail({
      to: wl.student_email,
      subject: "About your GAKU lesson request",
      html: `
        <p>Hi ${wl.student_name},</p>
        <p>Unfortunately, there is no availability to take lessons since lessons have a high demand.</p>
        <p>Please choose one of the app-only payment plans instead: <a href="https://japanese-level-check.vercel.app/app?preview=paywall">View plans</a></p>
        <p>Thank you for your understanding.<br/>GAKU Online Japanese</p>
      `,
    });
  } catch (e) {
    console.error("Failed to send rejection email:", e.message);
  }

  return res.status(200).json({ ok: true });
}

async function handleListOfficialStudents(supabase, res) {
  const { data, error } = await supabase.from("official_students").select("*").order("name");
  if (error) return res.status(500).json({ error: error.message });
  const students = data || [];

  // 累積休学月数: キャンセルフォームの記録(2026-08-01以降)から数える。失敗しても名簿の表示は止めない。
  try {
    const { data: reqs, error: rErr } = await supabase
      .from("cancellation_requests")
      .select("request_type, student_name, student_email, cancel_date, return_date, reschedule_date")
      .gte("cancel_date", "2026-07-01");
    if (rErr) throw rErr;

    const byId = new Map(students.map((s) => [s.id, []]));
    const byEmail = new Map(students.map((s) => [(s.email || "").trim().toLowerCase(), s.id]));
    const tokens = students.map((s) => ({ id: s.id, t: new Set(nameTokens(s.name)) }));

    for (const r of reqs || []) {
      const end = r.request_type === "cancel" ? r.return_date : r.reschedule_date;
      if (!r.cancel_date || !end) continue;
      let id = byEmail.get((r.student_email || "").trim().toLowerCase());
      if (!id && !r.student_email) {
        // メールのない古い申請は名前で照合(一致する人がちょうど1人のときだけ採用)
        const rt = nameTokens(r.student_name);
        const hits = tokens.filter((s) => rt.some((t) => s.t.has(t)));
        if (hits.length === 1) id = hits[0].id;
      }
      if (id) byId.get(id).push({ start: r.cancel_date, end });
    }

    const today = new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10); // 日本時間
    for (const s of students) {
      const auto = computeAbsenceMonths(byId.get(s.id) || [], today);
      const ov = s.absence_months_override;
      const overridden = ov !== null && ov !== undefined;
      s.absence = {
        confirmed: overridden ? ov : auto.confirmed,
        projected: overridden ? ov : auto.projected,
        months: auto.months,
        overridden,
        autoConfirmed: auto.confirmed,
        autoProjected: auto.projected,
        threshold: ABSENCE_MONTHS_THRESHOLD,
        countFrom: ABSENCE_COUNT_START,
      };
    }
  } catch (e) {
    console.error("absence months calc failed:", e.message);
  }

  return res.status(200).json({ students });
}

async function handleAddOfficialStudent(supabase, body, res) {
  const { name, email, notes, timezone, country, state, whatsapp } = body;
  if (!name || !email) return res.status(400).json({ error: "name and email are required" });
  const { data, error } = await supabase
    .from("official_students")
    .insert({
      name, email: email.trim().toLowerCase(), notes: notes || null,
      timezone: timezone || null, country: country || null, state: state || null,
      whatsapp: (typeof whatsapp === "string" && whatsapp.trim()) ? whatsapp.trim() : null,
    })
    .select()
    .single();
  if (error) return res.status(500).json({ error: error.message });
  return res.status(200).json({ ok: true, student: data });
}

async function handleUpdateOfficialStudent(supabase, body, res) {
  const { id, name, email, notes, timezone, country, state, whatsapp, absence_months_override } = body;
  if (!id) return res.status(400).json({ error: "id is required" });
  if (!name) return res.status(400).json({ error: "name is required" });

  const updates = { name };
  // 累積休学月数の手動調整(数字=その月数で固定 / null=自動計算に戻す)
  if (absence_months_override !== undefined) {
    if (absence_months_override === null || absence_months_override === "") updates.absence_months_override = null;
    else {
      const n = Number(absence_months_override);
      if (!Number.isInteger(n) || n < 0 || n > 120) return res.status(400).json({ error: "absence_months_override must be an integer 0-120 or null" });
      updates.absence_months_override = n;
    }
  }
  if (email !== undefined) updates.email = email.trim().toLowerCase();
  if (notes !== undefined) updates.notes = notes || null;
  if (timezone !== undefined) updates.timezone = timezone || null;
  if (country !== undefined) updates.country = country || null;
  if (state !== undefined) updates.state = state || null;
  if (whatsapp !== undefined) updates.whatsapp = (typeof whatsapp === "string" && whatsapp.trim()) ? whatsapp.trim() : null;

  const { data, error } = await supabase
    .from("official_students")
    .update(updates)
    .eq("id", id)
    .select()
    .single();
  if (error) return res.status(500).json({ error: error.message });
  return res.status(200).json({ ok: true, student: data });
}

async function handleListCancellationRequests(supabase, res) {
  const { data, error } = await supabase
    .from("cancellation_requests")
    .select("*")
    .order("created_at", { ascending: false });
  if (error) return res.status(500).json({ error: error.message });
  const requests = data || [];

  // 未確認の申請だけ、1ヶ月以上の欠席に当たるか・すでにGAKU Master停止中かを付ける
  await Promise.all(requests.filter((r) => !r.acknowledged).map(async (r) => {
    try {
      r.longAbsence = await assessLongAbsence(supabase, {
        email: r.student_email, requestType: r.request_type,
        cancelDate: r.cancel_date, returnDate: r.return_date, rescheduleDate: r.reschedule_date,
      });
    } catch (e) { r.longAbsence = null; }
    try {
      const { data: prof, error: pErr } = await supabase.from("profiles").select("absence_suspended_at")
        .eq("email", (r.student_email || "").toLowerCase()).maybeSingle();
      r.masterSuspended = !pErr && !!prof?.absence_suspended_at;
    } catch (e) { r.masterSuspended = false; }
  }));

  return res.status(200).json({ requests });
}

async function handleAcknowledgeCancellationRequest(supabase, body, res) {
  const { id, undo } = body;
  if (!id) return res.status(400).json({ error: "id is required" });
  // undo: true なら「確認済み」を取り消して未確認に戻す
  const patch = undo
    ? { acknowledged: false, acknowledged_at: null }
    : { acknowledged: true, acknowledged_at: new Date().toISOString() };
  const { error } = await supabase
    .from("cancellation_requests")
    .update(patch)
    .eq("id", id);
  if (error) return res.status(500).json({ error: error.message });
  return res.status(200).json({ ok: true });
}

async function handleSuspendGakuMaster(supabase, body, res) {
  const email = (body.email || "").trim().toLowerCase();
  if (!email) return res.status(400).json({ error: "email is required" });

  const { data: profile, error: findErr } = await supabase
    .from("profiles").select("id, name, email, is_paid").eq("email", email).maybeSingle();
  if (findErr) return res.status(500).json({ error: findErr.message });
  if (!profile) return res.status(404).json({ error: "この生徒のGAKU Masterアカウントが見つかりません（登録メールが違う可能性があります）" });
  if (profile.is_paid) return res.status(400).json({ error: "この生徒はすでに有料プランに加入しているため、停止の対象外です" });

  const { error: updErr } = await supabase
    .from("profiles").update({ absence_suspended_at: new Date().toISOString() }).eq("id", profile.id);
  if (updErr) {
    const hint = /absence_suspended_at/.test(updErr.message || "")
      ? "（profilesテーブルに absence_suspended_at 列がありません。Supabaseで追加のSQLを実行してください）" : "";
    return res.status(500).json({ error: updErr.message + hint });
  }

  if (body.requestId) {
    await supabase.from("cancellation_requests")
      .update({ acknowledged: true, acknowledged_at: new Date().toISOString() }).eq("id", body.requestId);
  }

  let emailed = false;
  try {
    await sendEmail({ to: email, subject: SUSPEND_EMAIL_SUBJECT, html: suspendEmailHtml(profile.name), replyTo: ADMIN_EMAIL });
    emailed = true;
  } catch (e) {
    console.error("Failed to send GAKU Master suspension email:", e.message);
  }
  return res.status(200).json({ ok: true, emailed });
}

async function handleListSuspendedGakuMaster(supabase, res) {
  const { data, error } = await supabase
    .from("profiles").select("id, name, email, absence_suspended_at")
    .not("absence_suspended_at", "is", null).order("absence_suspended_at", { ascending: false });
  if (error) return res.status(500).json({ error: error.message });
  return res.status(200).json({ students: data || [] });
}

async function handleResumeGakuMaster(supabase, body, res) {
  const email = (body.email || "").trim().toLowerCase();
  if (!email) return res.status(400).json({ error: "email is required" });
  const { data: profile, error: findErr } = await supabase
    .from("profiles").select("id").eq("email", email).maybeSingle();
  if (findErr) return res.status(500).json({ error: findErr.message });
  if (!profile) return res.status(404).json({ error: "この生徒のGAKU Masterアカウントが見つかりません" });
  const { error: updErr } = await supabase.from("profiles").update({ absence_suspended_at: null }).eq("id", profile.id);
  if (updErr) return res.status(500).json({ error: updErr.message });
  return res.status(200).json({ ok: true });
}

async function handleRescheduleBooking(supabase, body, res) {
  const { id, newDate, newTime, notifyStudent } = body;
  if (!id || !newDate || !newTime) return res.status(400).json({ error: "id, newDate and newTime are required" });
  const time = newTime.length === 5 ? newTime + ":00" : newTime;

  const { data: slot, error: findErr } = await supabase.from("teacher_availability").select("*").eq("id", id).maybeSingle();
  if (findErr) return res.status(500).json({ error: findErr.message });
  if (!slot) return res.status(404).json({ error: "予約が見つかりません" });
  if (slot.status !== "booked") return res.status(400).json({ error: "予約済みの枠ではありません" });

  const unchanged = slot.lesson_date === newDate && slot.start_time.slice(0, 5) === time.slice(0, 5);
  if (unchanged) return res.status(400).json({ error: "日時が変わっていません" });

  // 変更先に既に予約/ブロックがある場合は上書きしない
  const { data: clash, error: clashErr } = await supabase
    .from("teacher_availability").select("id, status, label")
    .eq("lesson_date", newDate).eq("start_time", time).maybeSingle();
  if (clashErr) return res.status(500).json({ error: clashErr.message });
  if (clash) {
    return res.status(409).json({
      error: `${newDate} ${time.slice(0, 5)} は既に${clash.status === "booked" ? "予約済み" : "ブロック済み"}です${clash.label ? `（${clash.label}）` : ""}。先にその枠を解除するか、別の日時を選んでください。`,
    });
  }

  // 日時を更新。日時が変わったのでリマインド送信済みフラグはリセットする（Zoomリンクはそのまま維持）
  const { error: updErr } = await supabase
    .from("teacher_availability")
    .update({ lesson_date: newDate, start_time: time, reminder_sent_at: null })
    .eq("id", id);
  if (updErr) return res.status(500).json({ error: updErr.message });

  // ウェイトリスト経由の予約は、確定日時も同期しておく
  if (slot.waitlist_request_id) {
    await supabase.from("waitlist_requests")
      .update({ confirmed_date: newDate, confirmed_time: time, updated_at: new Date().toISOString() })
      .eq("id", slot.waitlist_request_id);
  }

  // 生徒への通知（任意）。種類ごとに宛先・名前・タイムゾーンを引く
  let emailed = false;
  let emailNote = null;
  if (notifyStudent) {
    let name = null, email = null, tz = null;
    try {
      if (slot.official_student_id) {
        const { data } = await supabase.from("official_students").select("name, email, timezone").eq("id", slot.official_student_id).maybeSingle();
        if (data) { name = data.name; email = data.email; tz = data.timezone; }
      } else if (slot.waitlist_request_id) {
        const { data } = await supabase.from("waitlist_requests").select("student_name, student_email, student_timezone").eq("id", slot.waitlist_request_id).maybeSingle();
        if (data) { name = data.student_name; email = data.student_email; tz = data.student_timezone; }
      } else if (slot.trial_lesson_request_id) {
        const { data } = await supabase.from("trial_lesson_requests").select("full_name, email, timezone_used").eq("id", slot.trial_lesson_request_id).maybeSingle();
        if (data) { name = data.full_name; email = data.email; tz = data.timezone_used; }
      }
      if (email) {
        await sendEmail({
          to: email,
          replyTo: ADMIN_EMAIL,
          subject: "Your GAKU lesson time has been changed",
          html: `
            <p>Hi ${name || ""},</p>
            <p>Your lesson time has been changed. Your new lesson time is ${lessonTimeLine(newDate, time, tz)}.</p>
            <p>(Previous time: ${slot.lesson_date} ${slot.start_time.slice(0, 5)} Japan Standard Time)</p>
            <p>If this time doesn't work for you, please reply to this email.</p>
            <p>See you then!<br/>GAKU Online Japanese</p>
          `,
        });
        emailed = true;
      } else {
        emailNote = "この予約には生徒のメールアドレスが紐づいていないため、通知メールは送っていません。";
      }
    } catch (e) {
      console.error("Failed to send reschedule email:", e.message);
      emailNote = "日時は変更しましたが、通知メールの送信に失敗しました。";
    }
  }

  return res.status(200).json({ ok: true, emailed, emailNote });
}

// 管理画面の「予約の日時変更」欄の「キャンセル」ボタン。予約の種類(Free Trial/Official/Waitlist)を問わず枠を空け、
// cancellation_requests に「確認済み」として記録を残す（復帰予定日は無いので累積休学月数には数えない）。
async function handleCancelBooking(supabase, body, res) {
  const { id, notifyStudent } = body;
  if (!id) return res.status(400).json({ error: "id is required" });

  // 予約済みの枠だけを削除し、削除できた行を受け取る（二重押しでメールが2通出ないように）
  const { data: deleted, error: delErr } = await supabase
    .from("teacher_availability").delete().eq("id", id).eq("status", "booked").select();
  if (delErr) return res.status(500).json({ error: delErr.message });
  const slot = deleted && deleted[0];
  if (!slot) return res.status(404).json({ error: "予約が見つかりません（すでにキャンセルされた可能性があります）" });

  let name = slot.label || null, email = null, tz = null;
  try {
    if (slot.official_student_id) {
      const { data } = await supabase.from("official_students").select("name, email, timezone").eq("id", slot.official_student_id).maybeSingle();
      if (data) { name = data.name; email = data.email; tz = data.timezone; }
    } else if (slot.waitlist_request_id) {
      const { data } = await supabase.from("waitlist_requests").select("student_name, student_email, student_timezone").eq("id", slot.waitlist_request_id).maybeSingle();
      if (data) { name = data.student_name; email = data.student_email; tz = data.student_timezone; }
    } else if (slot.trial_lesson_request_id) {
      const { data } = await supabase.from("trial_lesson_requests").select("full_name, email, timezone_used").eq("id", slot.trial_lesson_request_id).maybeSingle();
      if (data) { name = data.full_name; email = data.email; tz = data.timezone_used; }
    }
  } catch (e) {
    console.error("cancel-booking student lookup failed:", e.message);
  }

  // ウェイトリスト経由の予約は、申請側のステータスも合わせる
  if (slot.waitlist_request_id) {
    await supabase.from("waitlist_requests")
      .update({ status: "cancelled", updated_at: new Date().toISOString() })
      .eq("id", slot.waitlist_request_id);
  }

  const { error: recErr } = await supabase.from("cancellation_requests").insert({
    request_type: "cancel",
    student_name: name || "(名前なし)",
    student_email: email ? email.trim().toLowerCase() : null,
    cancel_date: slot.lesson_date,
    auto_opened: true,
    matched_start_time: slot.start_time,
    matched_source: slot.source,
    matched_label: slot.label,
    acknowledged: true,
    acknowledged_at: new Date().toISOString(),
  });
  if (recErr) console.error("cancel-booking record insert failed:", recErr.message);

  let emailed = false;
  let emailNote = null;
  if (notifyStudent) {
    try {
      if (email) {
        const result = await sendEmail({
          to: email,
          replyTo: ADMIN_EMAIL,
          subject: "Your GAKU lesson has been canceled",
          html: `
            <p>Hi ${name || ""},</p>
            <p>Your lesson at ${lessonTimeLine(slot.lesson_date, slot.start_time, tz)} has been canceled.</p>
            <p>If you have any questions, please reply to this email.</p>
            <p>GAKU Online Japanese</p>
          `,
        });
        emailed = !(result && result.skipped);
        if (!emailed) emailNote = "送信先が無効のため、通知メールは送っていません。";
      } else {
        emailNote = "この予約には生徒のメールアドレスが紐づいていないため、通知メールは送っていません。";
      }
    } catch (e) {
      console.error("Failed to send cancellation email:", e.message);
      emailNote = "予約はキャンセルしましたが、通知メールの送信に失敗しました。";
    }
  }

  return res.status(200).json({ ok: true, emailed, emailNote, recordNote: recErr ? "キャンセル記録の保存に失敗しました。" : null });
}

async function handleSetZoomLink(supabase, body, res) {
  const { ids, zoomLink } = body;
  if (!Array.isArray(ids) || ids.length === 0) return res.status(400).json({ error: "ids (array) is required" });
  if (!zoomLink || typeof zoomLink !== "string") return res.status(400).json({ error: "zoomLink is required" });

  const { error, count } = await supabase
    .from("teacher_availability")
    .update({ zoom_link: zoomLink.trim() }, { count: "exact" })
    .in("id", ids)
    .eq("status", "booked");
  if (error) return res.status(500).json({ error: error.message });
  return res.status(200).json({ ok: true, updated: count ?? ids.length });
}

// JSTのlesson_date + start_timeをUTCのミリ秒に変換（JSTはUTC+9、DSTなし）
function jstSlotToUtcMs(lessonDate, startTime) {
  const [h, m, s] = startTime.split(":").map(Number);
  const utcMs = Date.parse(`${lessonDate}T00:00:00.000Z`) + ((h * 60 + m) * 60 + (s || 0)) * 1000 - 9 * 3600 * 1000;
  return utcMs;
}

// 日本時間の日時を、指定のIANAタイムゾーンでの表示文字列に変換する。
// tzが未設定/不正な場合はnullを返す（呼び出し側はJSTのみを載せる）。
function formatInStudentTimezone(lessonDate, startTime, tz) {
  if (!tz) return null;
  try {
    const jstDate = new Date(`${lessonDate}T${startTime.length === 5 ? startTime + ":00" : startTime}+09:00`);
    return jstDate.toLocaleString("en-US", {
      timeZone: tz, weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit",
    }) + ` (${tz} time)`;
  } catch {
    return null;
  }
}

// メール本文用に「日本時間 + （わかれば）生徒の現地時間」の1行を組み立てる
function lessonTimeLine(lessonDate, startTime, tz) {
  const local = formatInStudentTimezone(lessonDate, startTime, tz);
  const jstPart = `<strong>${lessonDate} ${startTime.slice(0, 5)} (Japan Standard Time)</strong>`;
  return local ? `${jstPart}<br/>Your local time: <strong>${local}</strong>` : jstPart;
}

async function handleSendLessonReminders(supabase, res) {
  const { data: candidates, error } = await supabase
    .from("teacher_availability")
    .select("*")
    .eq("status", "booked")
    .not("zoom_link", "is", null)
    .is("reminder_sent_at", null);
  if (error) return res.status(500).json({ error: error.message });

  const now = Date.now();
  // レッスン開始45分前〜開始10分後までを対象にする。
  // 下限を無くしたのは、Zoomリンクの登録が遅れた場合や外部cronの実行タイミングが
  // ずれた場合に「対象外になって二度と送られない」ことを防ぐため（バグ修正: 以前は
  // 20〜40分の狭い枠だけを対象にしており、この枠を逃した予約はリマインドメールが
  // 永久に届かなくなっていた＝「リンクだけ生徒に届いていない」の原因）。
  const due = (candidates || []).filter((s) => {
    const startMs = jstSlotToUtcMs(s.lesson_date, s.start_time);
    const minutesUntil = (startMs - now) / 60000;
    return minutesUntil <= 45 && minutesUntil >= -10;
  });

  if (due.length === 0) return res.status(200).json({ ok: true, sent: 0 });

  // ここで先に reminder_sent_at を条件付き（まだnullの行だけ）でセットし、
  // 「この呼び出しがこの予約の送信権を確保した」ことを原子的（atomic）に記録する。
  // バグ修正: 以前はメール送信が全て終わった後にまとめてマークしていたため、
  // 外部cronが（タイムアウト後の自動リトライ等で）同時に2〜3回この関数を呼ぶと、
  // どの呼び出しもまだ reminder_sent_at が null に見えて、同じ生徒に2〜3通の
  // リマインドメールを重複送信してしまっていた（「一回しか送ってないのに三回届く」の原因）。
  // .is("reminder_sent_at", null) 付きのUPDATEなら、先に確保した呼び出し以外は
  // 対象から外れるため、同じ予約を二重に確保することがなくなる。
  const dueIds = due.map((s) => s.id);
  const claimedAt = new Date().toISOString();
  const { data: claimed, error: claimErr } = await supabase
    .from("teacher_availability")
    .update({ reminder_sent_at: claimedAt })
    .in("id", dueIds)
    .is("reminder_sent_at", null)
    .select("*");
  if (claimErr) return res.status(500).json({ error: claimErr.message });

  const toSend = claimed || [];
  if (toSend.length === 0) return res.status(200).json({ ok: true, sent: 0 });

  const officialIds = [...new Set(toSend.filter((s) => s.official_student_id).map((s) => s.official_student_id))];
  const waitlistIds = [...new Set(toSend.filter((s) => s.waitlist_request_id).map((s) => s.waitlist_request_id))];
  const trialIds = [...new Set(toSend.filter((s) => s.trial_lesson_request_id).map((s) => s.trial_lesson_request_id))];

  const officialMap = {};
  if (officialIds.length > 0) {
    const { data } = await supabase.from("official_students").select("id, name, email, timezone").in("id", officialIds);
    (data || []).forEach((r) => { officialMap[r.id] = r; });
  }
  const waitlistMap = {};
  if (waitlistIds.length > 0) {
    const { data } = await supabase.from("waitlist_requests").select("id, student_name, student_email, student_timezone").in("id", waitlistIds);
    (data || []).forEach((r) => { waitlistMap[r.id] = r; });
  }
  const trialMap = {};
  if (trialIds.length > 0) {
    const { data } = await supabase.from("trial_lesson_requests").select("id, full_name, email, timezone_used").in("id", trialIds);
    (data || []).forEach((r) => { trialMap[r.id] = r; });
  }

  const sentIds = [];
  const failedIds = [];
  for (const slot of toSend) {
    let name = slot.label || "there";
    let email = null;
    let tz = null;
    if (slot.official_student_id && officialMap[slot.official_student_id]) {
      name = officialMap[slot.official_student_id].name;
      email = officialMap[slot.official_student_id].email;
      tz = officialMap[slot.official_student_id].timezone;
    } else if (slot.waitlist_request_id && waitlistMap[slot.waitlist_request_id]) {
      name = waitlistMap[slot.waitlist_request_id].student_name;
      email = waitlistMap[slot.waitlist_request_id].student_email;
      tz = waitlistMap[slot.waitlist_request_id].student_timezone;
    } else if (slot.trial_lesson_request_id && trialMap[slot.trial_lesson_request_id]) {
      name = trialMap[slot.trial_lesson_request_id].full_name;
      email = trialMap[slot.trial_lesson_request_id].email;
      tz = trialMap[slot.trial_lesson_request_id].timezone_used;
    }
    if (!email) continue; // メール不明な枠はスキップ（手動追加された枠等）— 送信権はそのまま確保済みでOK

    try {
      await sendEmail({
        to: email,
        subject: "Your GAKU lesson starts in 30 minutes!",
        html: `
          <p>Hi ${name},</p>
          <p>This is a reminder that your lesson today at ${lessonTimeLine(slot.lesson_date, slot.start_time, tz)} starts in about 30 minutes.</p>
          <p>Please join using this link:</p>
          <p><a href="${slot.zoom_link}">${slot.zoom_link}</a></p>
          <p>See you soon!<br/>GAKU Online Japanese</p>
        `,
      });
      sentIds.push(slot.id);
    } catch (e) {
      console.error(`Failed to send reminder for slot ${slot.id}:`, e.message);
      failedIds.push(slot.id);
    }
  }

  // 送信に失敗した分だけ送信権を解放（reminder_sent_atをnullに戻す）し、次回の呼び出しで再送を試みられるようにする。
  // これをしないと、Brevo側の一時的なエラーで送信に失敗した回だけ「確保はしたが送れなかった」状態のまま
  // 二度と再送されなくなってしまう（これも「リンクだけ届かない」の一因になり得る）。
  if (failedIds.length > 0) {
    await supabase.from("teacher_availability").update({ reminder_sent_at: null }).in("id", failedIds);
  }

  return res.status(200).json({ ok: true, sent: sentIds.length, failed: failedIds.length, checked: toSend.length });
}

// ---------- 生徒データのバックアップ ----------
// 長期間使わない生徒のデータ初期化(account-status.jsのGRACE_DAYS経過後の自動削除や退学処理)の前に、
// Seitoがボタン1つで全生徒の学習データを丸ごと保存しておくための機能。
// 保存先は student_data_backups(RLS有効・ポリシーなし=サーバーのservice roleだけが読み書き可能)。
// auth.usersへの外部キーは付けていないので、アカウントが削除されてもバックアップは残る。

// Supabaseの1回あたり1000行上限を超えても全件取れるよう、ページ分割して読む
async function fetchAllRows(supabase, table, columns = "*") {
  const pageSize = 1000;
  const rows = [];
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await supabase.from(table).select(columns).range(from, from + pageSize - 1);
    if (error) throw new Error(`${table}: ${error.message}`);
    rows.push(...(data || []));
    if (!data || data.length < pageSize) break;
  }
  return rows;
}

function groupBy(rows, key) {
  const map = new Map();
  for (const r of rows) {
    const k = r[key];
    if (!k) continue;
    if (!map.has(k)) map.set(k, []);
    map.get(k).push(r);
  }
  return map;
}

async function handleCreateBackup(supabase, body, res) {
  const label = typeof body.label === "string" ? body.label.trim().slice(0, 200) : "";
  try {
    const [
      profiles, bridge, vocab, engagement, funnel, jlptResults, mockRequests, feedback, agreements, invites,
    ] = await Promise.all([
      fetchAllRows(supabase, "profiles"),
      fetchAllRows(supabase, "migration_bridge"),
      fetchAllRows(supabase, "assigned_vocab"),
      fetchAllRows(supabase, "trial_engagement_days"),
      fetchAllRows(supabase, "trial_funnel_events"),
      fetchAllRows(supabase, "jlpt_results"),
      fetchAllRows(supabase, "jlpt_mock_test_requests"),
      fetchAllRows(supabase, "student_feedback"),
      fetchAllRows(supabase, "policy_agreements"),
      fetchAllRows(supabase, "invite_codes"),
    ]);

    const bridgeBy = new Map(bridge.map((b) => [b.user_id, b]));
    const vocabBy = groupBy(vocab, "student_id");
    const engagementBy = groupBy(engagement, "user_id");
    const funnelBy = groupBy(funnel, "user_id");
    const jlptBy = groupBy(jlptResults, "student_id");
    const mockBy = groupBy(mockRequests, "user_id");
    const feedbackBy = groupBy(feedback, "user_id");
    const agreementsBy = groupBy(agreements, "user_id");
    const invitesBy = groupBy(invites, "used_by");

    // 1生徒=1オブジェクト。復元するときは user_id で引けば、その生徒の全データが揃っている。
    const students = profiles.map((p) => ({
      user_id: p.id,
      email: p.email,
      name: p.name,
      profile: p,
      // 学習データ本体(単語帳・フォルダ・勉強ガイド・チェック状況など)はlocalStorageのスナップショットとしてここに入っている
      migration_bridge: bridgeBy.get(p.id)?.data || null,
      migration_bridge_updated_at: bridgeBy.get(p.id)?.updated_at || null,
      assigned_vocab: vocabBy.get(p.id) || [],
      trial_engagement_days: engagementBy.get(p.id) || [],
      trial_funnel_events: funnelBy.get(p.id) || [],
      jlpt_results: jlptBy.get(p.id) || [],
      jlpt_mock_test_requests: mockBy.get(p.id) || [],
      student_feedback: feedbackBy.get(p.id) || [],
      policy_agreements: agreementsBy.get(p.id) || [],
      invite_codes: invitesBy.get(p.id) || [],
    }));

    // プロフィールが既に消えている(退学処理などで削除済み)のに、データだけ残っているユーザーも取りこぼさない
    const knownIds = new Set(profiles.map((p) => p.id));
    const orphanIds = new Set();
    for (const m of [bridgeBy, vocabBy, jlptBy]) for (const id of m.keys()) if (!knownIds.has(id)) orphanIds.add(id);
    for (const id of orphanIds) {
      students.push({
        user_id: id,
        email: null,
        name: null,
        profile: null,
        migration_bridge: bridgeBy.get(id)?.data || null,
        migration_bridge_updated_at: bridgeBy.get(id)?.updated_at || null,
        assigned_vocab: vocabBy.get(id) || [],
        trial_engagement_days: [],
        trial_funnel_events: [],
        jlpt_results: jlptBy.get(id) || [],
        jlpt_mock_test_requests: [],
        student_feedback: [],
        policy_agreements: [],
        invite_codes: [],
      });
    }

    const createdAt = new Date().toISOString();
    const snapshot = { version: 1, created_at: createdAt, student_count: students.length, students };
    const sizeBytes = Buffer.byteLength(JSON.stringify(snapshot), "utf8");

    const { data: inserted, error: insErr } = await supabase
      .from("student_data_backups")
      .insert({ label: label || null, student_count: students.length, size_bytes: sizeBytes, snapshot })
      .select("id, created_at, label, student_count, size_bytes")
      .single();
    if (insErr) {
      const hint = /student_data_backups/.test(insErr.message || "") ? "（student_data_backupsテーブルがありません）" : "";
      return res.status(500).json({ error: insErr.message + hint });
    }
    return res.status(200).json({ ok: true, backup: inserted });
  } catch (e) {
    return res.status(500).json({ error: e.message });
  }
}

async function handleListBackups(supabase, res) {
  // snapshot本体は重いので一覧では返さない
  const { data, error } = await supabase
    .from("student_data_backups")
    .select("id, created_at, label, student_count, size_bytes")
    .order("created_at", { ascending: false })
    .limit(50);
  if (error) return res.status(500).json({ error: error.message });
  return res.status(200).json({ backups: data || [] });
}

async function handleDownloadBackup(supabase, body, res) {
  if (!body.id) return res.status(400).json({ error: "id is required" });
  const { data, error } = await supabase
    .from("student_data_backups")
    .select("id, created_at, label, student_count, size_bytes, snapshot")
    .eq("id", body.id)
    .maybeSingle();
  if (error) return res.status(500).json({ error: error.message });
  if (!data) return res.status(404).json({ error: "バックアップが見つかりません" });

  // Vercelの関数レスポンスは約4.5MBが上限。JLPT診断PDF(base64)が全体の約4割を占めるため、
  // ダウンロード用JSONからはPDF本体だけ除く(データベース内のバックアップには全部残っている)。
  let pdfOmitted = 0;
  for (const s of data.snapshot?.students || []) {
    for (const r of s.jlpt_results || []) {
      if (r.pdf_base64) { r.pdf_base64 = null; r.pdf_omitted_in_download = true; pdfOmitted += 1; }
    }
  }
  const payloadBytes = Buffer.byteLength(JSON.stringify(data), "utf8");
  if (payloadBytes > 4200000) {
    return res.status(413).json({ error: `バックアップが大きすぎて(${Math.round(payloadBytes / 1048576)}MB)ブラウザからは取り出せません。データベース内には保存済みです。` });
  }
  return res.status(200).json({ ok: true, backup: data, pdfOmitted });
}

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
  const supabase = getAdminClient();

  try {
    const body = req.body || {};
    const { action } = body;

    // secret不要（生徒向け・公開）のアクション
    if (action === "public-availability") return await handlePublicAvailability(supabase, body, res);
    if (action === "submit-waitlist") return await handleSubmitWaitlist(supabase, body, res);

    if (action === "my-lessons") return await handleMyLessons(supabase, req, res);

    // secret必須（先生向け）のアクション
    if (!requireAdmin(body)) return res.status(401).json({ error: "Unauthorized" });

    if (action === "list-waitlist") return await handleListWaitlist(supabase, res);
    if (action === "list-availability") return await handleListAvailability(supabase, body, res);
    if (action === "block-slot") return await handleBlockSlot(supabase, body, res);
    if (action === "unblock-slot") return await handleUnblockSlot(supabase, body, res);
    if (action === "add-official-booking") return await handleAddOfficialBooking(supabase, body, res);
    if (action === "confirm-booking") return await handleConfirmBooking(supabase, body, res);
    if (action === "reject-waitlist") return await handleRejectWaitlist(supabase, body, res);
    if (action === "list-official-students") return await handleListOfficialStudents(supabase, res);
    if (action === "add-official-student") return await handleAddOfficialStudent(supabase, body, res);
    if (action === "update-official-student") return await handleUpdateOfficialStudent(supabase, body, res);
    if (action === "suspend-gaku-master") return await handleSuspendGakuMaster(supabase, body, res);
    if (action === "list-suspended-gaku-master") return await handleListSuspendedGakuMaster(supabase, res);
    if (action === "resume-gaku-master") return await handleResumeGakuMaster(supabase, body, res);
    if (action === "reschedule-booking") return await handleRescheduleBooking(supabase, body, res);
    if (action === "cancel-booking") return await handleCancelBooking(supabase, body, res);
    if (action === "set-zoom-link") return await handleSetZoomLink(supabase, body, res);
    if (action === "send-lesson-reminders") return await handleSendLessonReminders(supabase, res);
    if (action === "send-notice-now") return await handleSendNoticeNow(supabase, body, res);
    if (action === "list-cancellation-requests") return await handleListCancellationRequests(supabase, res);
    if (action === "acknowledge-cancellation-request") return await handleAcknowledgeCancellationRequest(supabase, body, res);
    if (action === "create-backup") return await handleCreateBackup(supabase, body, res);
    if (action === "list-backups") return await handleListBackups(supabase, res);
    if (action === "download-backup") return await handleDownloadBackup(supabase, body, res);

    return res.status(400).json({ error: "Unknown action" });
  } catch (e) {
    return res.status(500).json({ error: e.message });
  }
}
