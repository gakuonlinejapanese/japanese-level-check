import React, { useCallback, useEffect, useState } from "react";
import { supabase } from "./supabaseClient";

// Official Student専用の「レッスン予定」「キャンセル・リスケ」。
// 表示するかどうかも中身も、サーバー(api/schedule.js の my-lessons)がログイン中のメールで決める。
const FORM_URL = "https://japanese-level-check.vercel.app/cancel-reschedule.html";

const TEXT = {
  "English": {"schedule": "Lesson Schedule", "form": "Cancel / Reschedule", "reschedule": "Reschedule", "cancel": "Cancel", "empty": "No upcoming lessons.", "verify": "Please confirm your email address (open the link we emailed you) to see your lessons.", "error": "Could not load your lessons.", "retry": "Try again", "japan": "Japan time", "local": "Your time", "close": "Close"},
  "French": {"schedule": "Calendrier des cours", "form": "Annuler / Reporter", "reschedule": "Reporter", "cancel": "Annuler", "empty": "Aucun cours à venir.", "verify": "Veuillez confirmer votre adresse e-mail (ouvrez le lien envoyé par e-mail) pour voir vos cours.", "error": "Impossible de charger vos cours.", "retry": "Réessayer", "japan": "Heure du Japon", "local": "Votre heure", "close": "Fermer"},
  "Spanish": {"schedule": "Horario de clases", "form": "Cancelar / Reprogramar", "reschedule": "Reprogramar", "cancel": "Cancelar", "empty": "No hay clases próximas.", "verify": "Confirma tu correo (abre el enlace que te enviamos) para ver tus clases.", "error": "No se pudieron cargar tus clases.", "retry": "Reintentar", "japan": "Hora de Japón", "local": "Tu hora", "close": "Cerrar"},
  "Portuguese": {"schedule": "Agenda de aulas", "form": "Cancelar / Remarcar", "reschedule": "Remarcar", "cancel": "Cancelar", "empty": "Não há próximas aulas.", "verify": "Confirme seu e-mail (abra o link que enviamos) para ver suas aulas.", "error": "Não foi possível carregar suas aulas.", "retry": "Tentar novamente", "japan": "Horário do Japão", "local": "Seu horário", "close": "Fechar"},
  "German": {"schedule": "Stundenplan", "form": "Absagen / Verschieben", "reschedule": "Verschieben", "cancel": "Absagen", "empty": "Keine anstehenden Stunden.", "verify": "Bitte bestätige deine E-Mail-Adresse (Link in unserer E-Mail), um deine Stunden zu sehen.", "error": "Deine Stunden konnten nicht geladen werden.", "retry": "Erneut versuchen", "japan": "Japanische Zeit", "local": "Deine Zeit", "close": "Schließen"},
  "Italian": {"schedule": "Calendario lezioni", "form": "Annulla / Riprogramma", "reschedule": "Riprogramma", "cancel": "Annulla", "empty": "Nessuna lezione in programma.", "verify": "Conferma il tuo indirizzo e-mail (apri il link che ti abbiamo inviato) per vedere le lezioni.", "error": "Impossibile caricare le lezioni.", "retry": "Riprova", "japan": "Ora del Giappone", "local": "La tua ora", "close": "Chiudi"},
  "Chinese (Simplified)": {"schedule": "课程安排", "form": "取消 / 改期", "reschedule": "改期", "cancel": "取消", "empty": "暂无即将开始的课程。", "verify": "请先确认邮箱（打开我们发送的链接）后查看课程。", "error": "无法加载课程。", "retry": "重试", "japan": "日本时间", "local": "你的当地时间", "close": "关闭"},
  "Chinese (Traditional)": {"schedule": "課程安排", "form": "取消 / 改期", "reschedule": "改期", "cancel": "取消", "empty": "目前沒有即將開始的課程。", "verify": "請先確認電子郵件（開啟我們寄出的連結）後查看課程。", "error": "無法載入課程。", "retry": "重試", "japan": "日本時間", "local": "你的當地時間", "close": "關閉"},
  "Korean": {"schedule": "수업 일정", "form": "취소 / 일정 변경", "reschedule": "일정 변경", "cancel": "취소", "empty": "예정된 수업이 없습니다.", "verify": "수업을 보려면 이메일 주소를 확인해 주세요(보내드린 링크를 여세요).", "error": "수업을 불러오지 못했습니다.", "retry": "다시 시도", "japan": "일본 시간", "local": "현지 시간", "close": "닫기"},
  "Thai": {"schedule": "ตารางเรียน", "form": "ยกเลิก / เลื่อนเรียน", "reschedule": "เลื่อนเรียน", "cancel": "ยกเลิก", "empty": "ไม่มีคลาสที่กำลังจะมาถึง", "verify": "โปรดยืนยันอีเมล (เปิดลิงก์ที่เราส่งให้) เพื่อดูตารางเรียน", "error": "โหลดตารางเรียนไม่ได้", "retry": "ลองอีกครั้ง", "japan": "เวลาญี่ปุ่น", "local": "เวลาของคุณ", "close": "ปิด"},
  "Malay": {"schedule": "Jadual kelas", "form": "Batal / Jadual semula", "reschedule": "Jadual semula", "cancel": "Batal", "empty": "Tiada kelas akan datang.", "verify": "Sila sahkan e-mel anda (buka pautan yang kami hantar) untuk melihat kelas.", "error": "Tidak dapat memuatkan kelas anda.", "retry": "Cuba lagi", "japan": "Waktu Jepun", "local": "Waktu anda", "close": "Tutup"},
  "Indonesian": {"schedule": "Jadwal les", "form": "Batal / Jadwal ulang", "reschedule": "Jadwal ulang", "cancel": "Batalkan", "empty": "Tidak ada les mendatang.", "verify": "Konfirmasikan email Anda (buka tautan yang kami kirim) untuk melihat les.", "error": "Les tidak dapat dimuat.", "retry": "Coba lagi", "japan": "Waktu Jepang", "local": "Waktu Anda", "close": "Tutup"},
  "Vietnamese": {"schedule": "Lịch học", "form": "Hủy / Đổi lịch", "reschedule": "Đổi lịch", "cancel": "Hủy", "empty": "Chưa có buổi học sắp tới.", "verify": "Vui lòng xác nhận email (mở liên kết chúng tôi đã gửi) để xem lịch học.", "error": "Không tải được lịch học.", "retry": "Thử lại", "japan": "Giờ Nhật Bản", "local": "Giờ của bạn", "close": "Đóng"},
  "Hindi": {"schedule": "कक्षा समय-सारणी", "form": "रद्द करें / समय बदलें", "reschedule": "समय बदलें", "cancel": "रद्द करें", "empty": "कोई आगामी कक्षा नहीं है।", "verify": "कक्षाएँ देखने के लिए अपना ईमेल पुष्टि करें (भेजा गया लिंक खोलें)।", "error": "आपकी कक्षाएँ लोड नहीं हो सकीं।", "retry": "फिर कोशिश करें", "japan": "जापान समय", "local": "आपका समय", "close": "बंद करें"},
  "Japanese": {"schedule": "レッスン予定", "form": "キャンセル・リスケ", "reschedule": "リスケ", "cancel": "キャンセル", "empty": "今後のレッスン予定はありません。", "verify": "予定を表示するには、メールアドレスの確認が必要です（お送りしたリンクを開いてください）。", "error": "予定を読み込めませんでした。", "retry": "再読み込み", "japan": "日本時間", "local": "現地時間", "close": "閉じる"},
  "Turkish": {"schedule": "Ders programı", "form": "İptal / Erteleme", "reschedule": "Ertele", "cancel": "İptal et", "empty": "Yaklaşan ders yok.", "verify": "Derslerinizi görmek için e-postanızı onaylayın (gönderdiğimiz bağlantıyı açın).", "error": "Dersler yüklenemedi.", "retry": "Tekrar dene", "japan": "Japonya saati", "local": "Sizin saatiniz", "close": "Kapat"},
  "Nepali": {"schedule": "कक्षा तालिका", "form": "रद्द / समय परिवर्तन", "reschedule": "समय बदल्नुहोस्", "cancel": "रद्द गर्नुहोस्", "empty": "आगामी कक्षा छैन।", "verify": "कक्षा हेर्न आफ्नो इमेल पुष्टि गर्नुहोस् (पठाइएको लिङ्क खोल्नुहोस्)।", "error": "कक्षाहरू लोड हुन सकेन।", "retry": "फेरि प्रयास गर्नुहोस्", "japan": "जापान समय", "local": "तपाईंको समय", "close": "बन्द गर्नुहोस्"},
  "Filipino": {"schedule": "Iskedyul ng leksyon", "form": "Kanselahin / Ilipat", "reschedule": "Ilipat", "cancel": "Kanselahin", "empty": "Walang paparating na leksyon.", "verify": "Kumpirmahin ang iyong email (buksan ang link na ipinadala namin) para makita ang mga leksyon.", "error": "Hindi ma-load ang iyong mga leksyon.", "retry": "Subukan ulit", "japan": "Oras sa Japan", "local": "Oras mo", "close": "Isara"},
};

export const officialText = (lang) => TEXT[lang] || TEXT.English;

export function useMyLessons(userId) {
  const [state, setState] = useState({ official: false, lessons: [], error: false });
  const reload = useCallback(async () => {
    if (!supabase || !userId) { setState({ official: false, lessons: [], error: false }); return; }
    try {
      const { data } = await supabase.auth.getSession();
      const token = data?.session?.access_token;
      if (!token) return;
      const r = await fetch("/api/schedule", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
        body: JSON.stringify({ action: "my-lessons" }),
      });
      if (!r.ok) throw new Error("my-lessons " + r.status);
      const j = await r.json();
      setState({ ...j, userId, lessons: j.lessons || [], error: false });
    } catch {
      setState((s) => ({ ...s, error: true }));
    }
  }, [userId]);
  useEffect(() => { reload(); }, [reload]);
  // フォーム送信後にアプリへ戻ったら、最新の予定を読み直す
  useEffect(() => {
    const onShow = () => { if (document.visibilityState === "visible") reload(); };
    document.addEventListener("visibilitychange", onShow);
    return () => document.removeEventListener("visibilitychange", onShow);
  }, [reload]);
  // 別アカウントに切り替わった直後に、前の人の予定を出さない
  const current = state.userId === userId ? state : { official: false, lessons: [], error: false };
  return { ...current, reload };
}

// 名前やメールがサーバーの記録に残らないよう、? ではなく # で渡す
function openForm(info, type, date) {
  const p = new URLSearchParams();
  if (info.name) p.set("name", info.name);
  if (info.email) p.set("email", info.email);
  if (type) p.set("type", type);
  if (date) p.set("date", date);
  window.open(FORM_URL + "#" + p.toString(), "_blank", "noopener");
}

export const openCancelForm = (info) => openForm(info);

function localTime(lesson, tz) {
  try {
    const d = new Date(`${lesson.date}T${lesson.time}:00+09:00`);
    return d.toLocaleString(undefined, { ...(tz ? { timeZone: tz } : {}), weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  } catch {
    return null;
  }
}

export function LessonScheduleModal({ info, lang, onClose }) {
  const t = officialText(lang);
  const btn = { flex: 1, padding: "10px 8px", borderRadius: 10, border: "none", fontSize: 13, fontWeight: 700, cursor: "pointer" };
  return (
    <div onClick={onClose} style={{ position: "fixed", inset: 0, zIndex: 1000, background: "rgba(0,0,0,0.65)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
      <div onClick={(e) => e.stopPropagation()} role="dialog" aria-label={t.schedule} style={{ width: "100%", maxWidth: 420, maxHeight: "82vh", overflowY: "auto", background: "#111827", border: "1px solid #1e293b", borderRadius: 16, padding: 18, color: "#f1f5f9" }}>
        <p style={{ margin: "0 0 2px", fontSize: 16, fontWeight: 800 }}>📅 {t.schedule}</p>
        <p style={{ margin: "0 0 14px", fontSize: 12, color: "#94a3b8" }}>{info.name}</p>
        {info.error && (
          <div style={{ marginBottom: 12 }}>
            <p style={{ fontSize: 13, color: "#fca5a5", margin: "0 0 8px" }}>{t.error}</p>
            <button onClick={info.reload} style={{ ...btn, flex: "none", background: "#1e293b", color: "#f1f5f9" }}>{t.retry}</button>
          </div>
        )}
        {info.needsVerification ? (
          <p style={{ fontSize: 13, lineHeight: 1.6 }}>{t.verify}</p>
        ) : info.lessons.length === 0 && !info.error ? (
          <p style={{ fontSize: 13 }}>{t.empty}</p>
        ) : info.lessons.map((l) => (
          <div key={l.date + l.time} style={{ border: "1px solid #1e293b", borderRadius: 12, padding: 12, marginBottom: 10 }}>
            <p style={{ margin: 0, fontSize: 14, fontWeight: 700 }}>{localTime(l, info.timezone)}</p>
            <p style={{ margin: "2px 0 0", fontSize: 11, color: "#94a3b8" }}>{t.local}{info.timezone ? ` (${info.timezone})` : ""}</p>
            <p style={{ margin: "6px 0 10px", fontSize: 12, color: "#94a3b8" }}>{t.japan}: {l.date} {l.time}{l.durationMinutes ? ` · ${l.durationMinutes} min` : ""}</p>
            <div style={{ display: "flex", gap: 8 }}>
              <button onClick={() => openForm(info, "reschedule", l.date)} style={{ ...btn, background: "#16a34a", color: "#fff" }}>{t.reschedule}</button>
              <button onClick={() => openForm(info, "cancel", l.date)} style={{ ...btn, background: "#fee2e2", color: "#b91c1c" }}>{t.cancel}</button>
            </div>
          </div>
        ))}
        <button onClick={onClose} style={{ ...btn, width: "100%", background: "#1e293b", color: "#f1f5f9" }}>{t.close}</button>
      </div>
    </div>
  );
}
