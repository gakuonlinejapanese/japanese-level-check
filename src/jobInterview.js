// Interview-practice videos and notes for students whose Final Goal is "Get a job in Japan"
// (added 2026-12-01). Shown for EVERY level: in Resources → Links, and in the weekly schedule.
// The video list was supplied by Seito. Titles stay in Japanese in every UI language.

const yt = (id) => `https://www.youtube.com/watch?v=${id}`;
const ytSearch = (q) => `https://www.youtube.com/results?search_query=${encodeURIComponent(q).replace(/%2B/g, "+")}`;

export const JOB_INTERVIEW_CATEGORIES = [
  { titleKey: "jobCatCompany", videos: [
    { n: 1, title: "【最新】「面接の流れ」を現役面接官が実践！｜採用面接シミュレーション【中途編】", url: yt("hJwKFf5J91E") },
    { n: 2, title: "【最新】「面接の流れ」を現役面接官が実践！｜採用面接シミュレーション【新卒編】", url: yt("90k7VtTnN7U") },
    { n: 3, title: "〖面接〗転職で絶対聞かれる質問集", url: yt("TJKfxslYzmE") },
    { n: 4, title: "〖模擬面接チャレンジ〗（22卒 IT業界 志望篇）", url: yt("RtmX2Rge2kU") },
    { n: 5, title: "〖圧迫面接〗（成城大学 IT営業職 志望篇）", url: yt("sFDxwI2PFnQ") },
    { n: 6, title: "〖圧迫面接〗（國學院大学 IT業界志望篇）", url: yt("fhY_A8fZeWM") },
    { n: 7, title: "〖ITエンジニア志望必見！〗現役採用担当によるガチ面接を受けてみた結果…", url: yt("SRk3L7yoaw8") },
  ] },
  { titleKey: "jobCatHotel", videos: [
    { n: 8, title: "外国人留学生ホテル面接生中継（ほんとうの面接です）", url: yt("vOsR6MORpho") },
    { n: 9, title: "【N1/N2】ホテルフロント面接 | Japanese Hotel Front Desk Interview SV008", url: yt("fOX9mAGfCmk") },
    { n: 10, title: "ホテルフロントスタッフの面接練習・質問10問", url: ytSearch("ホテルフロント+面接+練習") },
    { n: 11, title: "旅館スタッフ採用面接・模擬面接", url: ytSearch("旅館+採用面接+模擬面接") },
    { n: 12, title: "ホテルスタッフの模擬面接", url: ytSearch("ホテルスタッフ+模擬面接") },
  ] },
  { titleKey: "jobCatOffers", videos: [
    { n: 13, title: "〖内定する面接はこちら〗元伊藤忠人事部（歴22年）と4商社内定者が模擬面接を実践します！", url: yt("Py5J4c5giKE") },
    { n: 14, title: "〖面接公開〗3大商社内定者の最強面接を公開します。", url: yt("X2VwgiItAng") },
    { n: 15, title: "野村総研内定者の模擬面接を公開！", url: yt("W1dsE4udfCQ") },
    { n: 16, title: "〖模擬面接〗休学した明治大学4年生が元Yahoo社員と模擬面接!?", url: yt("NyFFmsaTs_w") },
    { n: 17, title: "〖就活〗大絶賛＆余裕で合格！複数の難関企業から内定を勝ち取った就活生の模擬面接", url: yt("XM65UcjyruY") },
  ] },
  { titleKey: "jobCatForeign", videos: [
    { n: 18, title: "外国人留学生のホテル面接", url: yt("vOsR6MORpho") },
    { n: 19, title: "外国人向け日本企業の就職面接練習", url: ytSearch("外国人+日本企業+就職面接+模擬") },
    { n: 20, title: "特定技能・宿泊分野の面接練習", url: ytSearch("特定技能+宿泊+面接練習") },
    { n: 21, title: "特定技能・外食分野の面接練習", url: ytSearch("特定技能+外食+面接練習") },
  ] },
];

// Schedule rotation: each video once (No.18 is the same video as No.8).
export const JOB_SCHEDULE_VIDEOS = JOB_INTERVIEW_CATEGORIES.flatMap(c => c.videos)
  .filter((v, i, arr) => arr.findIndex(x => x.url === v.url) === i);

export function isJobGoal(goal, displayGoal) {
  const goals = Array.isArray(goal) ? goal : (goal ? [goal] : []);
  return goals.includes("Get a job in Japan") || (displayGoal || "").includes("Get a job in Japan");
}

const SPEAKING_SKILLS = ["conversation", "listening", "pronunciation"];
export function needsJobSpeakingSkill(goal, skills) {
  return isJobGoal(goal) && !(skills || []).some(s => SPEAKING_SKILLS.includes(s));
}

// Up to 3 interview videos a week, spread over the student's study days, moving on to the next
// videos each week. Returns { dayName: video }. This is display-only: the saved study guide is
// never modified.
export function jobVideosForWeek(schedule, weekdays, week) {
  const active = weekdays.filter(d => (schedule?.[d] || []).some(t => !t.rest));
  const per = Math.min(3, active.length);
  if (!per) return {};
  const days = per < 3 ? active : [active[0], active[Math.floor(active.length / 2)], active[active.length - 1]];
  const start = (Math.max(1, week) - 1) * per;
  const out = {};
  days.forEach((d, i) => { out[d] = JOB_SCHEDULE_VIDEOS[(start + i) % JOB_SCHEDULE_VIDEOS.length]; });
  return out;
}

const text = (jobN2Note, jobSkillsWarning, jobVideosTitle, jobVideosDesc, jobCatCompany, jobCatHotel, jobCatOffers, jobCatForeign, jobSchedLabel) =>
  ({ jobN2Note, jobSkillsWarning, jobVideosTitle, jobVideosDesc, jobCatCompany, jobCatHotel, jobCatOffers, jobCatForeign, jobSchedLabel });

export const JOB_TEXT = {
  "English": text(
    "You can select this, but to actually work in Japan, JLPT N2 is required (some types of jobs may hire at N3 or N4).",
    "Conversation skills are essential for working in Japan. Please select some or all of Conversation, Listening and Pronunciation.",
    "💼 Job Interview Practice", "Watch these Japanese mock interviews to prepare for working in Japan.",
    "① Mock interviews at Japanese companies", "② Hotel & ryokan interviews", "③ Real interviews by successful candidates", "④ For Japanese learners & foreign applicants",
    "Interview practice"),
  "French": text(
    "Vous pouvez sélectionner cet objectif, mais pour réellement travailler au Japon, le JLPT N2 est indispensable (certains métiers peuvent recruter au niveau N3 ou N4).",
    "La conversation est indispensable pour travailler au Japon. Veuillez sélectionner tout ou partie de : Conversation, Écoute et Prononciation.",
    "💼 Entraînement à l'entretien d'embauche", "Regardez ces simulations d'entretien en japonais pour vous préparer à travailler au Japon.",
    "① Simulations d'entretien en entreprise japonaise", "② Entretiens en hôtel et ryokan", "③ Vrais entretiens de candidats retenus", "④ Pour les apprenants et candidats étrangers",
    "Entraînement à l'entretien"),
  "Spanish": text(
    "Puedes seleccionarlo, pero para trabajar realmente en Japón se necesita el JLPT N2 (en algunos puestos pueden contratar con N3 o N4).",
    "La conversación es imprescindible para trabajar en Japón. Selecciona alguna o todas estas opciones: Conversación, Comprensión auditiva y Pronunciación.",
    "💼 Práctica de entrevistas de trabajo", "Mira estas entrevistas simuladas en japonés para prepararte para trabajar en Japón.",
    "① Entrevistas simuladas en empresas japonesas", "② Entrevistas en hoteles y ryokan", "③ Entrevistas reales de candidatos contratados", "④ Para estudiantes y candidatos extranjeros",
    "Práctica de entrevista"),
  "Portuguese": text(
    "Você pode selecionar, mas para realmente trabalhar no Japão é necessário o JLPT N2 (algumas vagas podem contratar com N3 ou N4).",
    "A conversação é indispensável para trabalhar no Japão. Selecione uma ou todas estas opções: Conversação, Compreensão auditiva e Pronúncia.",
    "💼 Treino para entrevista de emprego", "Assista a estas entrevistas simuladas em japonês para se preparar para trabalhar no Japão.",
    "① Entrevistas simuladas em empresas japonesas", "② Entrevistas em hotéis e ryokan", "③ Entrevistas reais de candidatos aprovados", "④ Para estudantes e candidatos estrangeiros",
    "Treino de entrevista"),
  "German": text(
    "Du kannst dieses Ziel wählen, aber um wirklich in Japan zu arbeiten, ist der JLPT N2 erforderlich (in manchen Berufen wird auch mit N3 oder N4 eingestellt).",
    "Für die Arbeit in Japan ist Gesprächsfähigkeit unverzichtbar. Bitte wähle einige oder alle aus: Konversation, Hörverstehen und Aussprache.",
    "💼 Training für das Vorstellungsgespräch", "Sieh dir diese japanischen Übungsinterviews an, um dich auf die Arbeit in Japan vorzubereiten.",
    "① Übungsinterviews bei japanischen Firmen", "② Interviews für Hotels und Ryokan", "③ Echte Interviews erfolgreicher Bewerber", "④ Für Lernende und ausländische Bewerber",
    "Interview-Training"),
  "Italian": text(
    "Puoi selezionarlo, ma per lavorare davvero in Giappone è necessario il JLPT N2 (per alcuni lavori si può essere assunti con N3 o N4).",
    "La conversazione è indispensabile per lavorare in Giappone. Seleziona alcune o tutte queste voci: Conversazione, Ascolto e Pronuncia.",
    "💼 Preparazione al colloquio di lavoro", "Guarda questi colloqui simulati in giapponese per prepararti a lavorare in Giappone.",
    "① Colloqui simulati in aziende giapponesi", "② Colloqui in hotel e ryokan", "③ Colloqui reali di candidati assunti", "④ Per studenti e candidati stranieri",
    "Pratica del colloquio"),
  "Chinese (Simplified)": text(
    "可以选择此目标，但要真正在日本工作，必须达到JLPT N2（部分职种N3、N4也有可能被录用）。",
    "在日本工作一定需要会话能力，请在“会话、听力、发音”中选择全部或几项。",
    "💼 求职面试练习", "观看这些日语模拟面试，为在日本工作做准备。",
    "① 日本企业模拟面试", "② 酒店・旅馆面试", "③ 被录用者的实际面试公开", "④ 面向日语学习者・外国人",
    "面试练习"),
  "Chinese (Traditional)": text(
    "可以選擇此目標，但要真正在日本工作，必須達到JLPT N2（部分職種N3、N4也有可能被錄用）。",
    "在日本工作一定需要會話能力，請在「會話、聽力、發音」中選擇全部或幾項。",
    "💼 求職面試練習", "觀看這些日語模擬面試，為在日本工作做準備。",
    "① 日本企業模擬面試", "② 飯店・旅館面試", "③ 錄取者的實際面試公開", "④ 適合日語學習者・外國人",
    "面試練習"),
  "Korean": text(
    "선택은 가능하지만, 실제로 일본에서 일하려면 JLPT N2가 필수입니다(직종에 따라 N3, N4로 채용되는 경우도 있습니다).",
    "일본에서 일하려면 회화 능력이 꼭 필요합니다. 회화, 듣기, 발음 중 전부 또는 몇 가지를 선택해 주세요.",
    "💼 취업 면접 연습", "일본어 모의 면접 영상을 보며 일본 취업을 준비하세요.",
    "① 일본 기업 모의 면접", "② 호텔・료칸 면접", "③ 합격자의 실제 면접 공개", "④ 일본어 학습자・외국인용",
    "면접 연습"),
  "Thai": text(
    "คุณเลือกเป้าหมายนี้ได้ แต่หากจะทำงานในญี่ปุ่นจริง จำเป็นต้องมี JLPT N2 (บางสายงานอาจรับระดับ N3 หรือ N4)",
    "การทำงานในญี่ปุ่นจำเป็นต้องมีทักษะการสนทนา กรุณาเลือกบางข้อหรือทั้งหมดจาก การสนทนา การฟัง และการออกเสียง",
    "💼 ฝึกสัมภาษณ์งาน", "ดูวิดีโอจำลองการสัมภาษณ์ภาษาญี่ปุ่นเพื่อเตรียมตัวทำงานในญี่ปุ่น",
    "① จำลองสัมภาษณ์บริษัทญี่ปุ่น", "② สัมภาษณ์งานโรงแรมและเรียวกัง", "③ การสัมภาษณ์จริงของผู้ที่ได้งาน", "④ สำหรับผู้เรียนภาษาญี่ปุ่นและชาวต่างชาติ",
    "ฝึกสัมภาษณ์"),
  "Malay": text(
    "Anda boleh memilihnya, tetapi untuk benar-benar bekerja di Jepun, JLPT N2 diperlukan (sesetengah jenis pekerjaan mungkin menerima N3 atau N4).",
    "Kemahiran perbualan amat diperlukan untuk bekerja di Jepun. Sila pilih sebahagian atau semua daripada Perbualan, Pendengaran dan Sebutan.",
    "💼 Latihan Temu Duga Kerja", "Tonton temu duga olok-olok dalam bahasa Jepun ini untuk bersedia bekerja di Jepun.",
    "① Temu duga olok-olok syarikat Jepun", "② Temu duga hotel & ryokan", "③ Temu duga sebenar calon yang berjaya", "④ Untuk pelajar bahasa Jepun & warga asing",
    "Latihan temu duga"),
  "Indonesian": text(
    "Anda bisa memilihnya, tetapi untuk benar-benar bekerja di Jepang diperlukan JLPT N2 (beberapa jenis pekerjaan bisa menerima N3 atau N4).",
    "Kemampuan percakapan sangat dibutuhkan untuk bekerja di Jepang. Silakan pilih sebagian atau semua dari Percakapan, Mendengarkan, dan Pelafalan.",
    "💼 Latihan Wawancara Kerja", "Tonton simulasi wawancara berbahasa Jepang ini untuk bersiap bekerja di Jepang.",
    "① Simulasi wawancara perusahaan Jepang", "② Wawancara hotel & ryokan", "③ Wawancara asli pelamar yang diterima", "④ Untuk pelajar bahasa Jepang & warga asing",
    "Latihan wawancara"),
  "Vietnamese": text(
    "Bạn có thể chọn mục này, nhưng để thực sự làm việc tại Nhật thì bắt buộc phải có JLPT N2 (một số ngành nghề có thể tuyển ở trình độ N3 hoặc N4).",
    "Làm việc tại Nhật nhất định cần khả năng hội thoại. Hãy chọn một vài hoặc tất cả các mục: Hội thoại, Nghe và Phát âm.",
    "💼 Luyện phỏng vấn xin việc", "Xem các video phỏng vấn thử bằng tiếng Nhật để chuẩn bị đi làm tại Nhật.",
    "① Phỏng vấn thử tại công ty Nhật", "② Phỏng vấn khách sạn & ryokan", "③ Phỏng vấn thực tế của ứng viên trúng tuyển", "④ Dành cho người học tiếng Nhật & người nước ngoài",
    "Luyện phỏng vấn"),
  "Hindi": text(
    "आप इसे चुन सकते हैं, लेकिन जापान में वास्तव में काम करने के लिए JLPT N2 ज़रूरी है (कुछ तरह की नौकरियों में N3 या N4 पर भी भर्ती हो सकती है)।",
    "जापान में काम करने के लिए बातचीत की क्षमता ज़रूरी है। कृपया बातचीत, सुनना और उच्चारण में से कुछ या सभी चुनें।",
    "💼 नौकरी के इंटरव्यू का अभ्यास", "जापान में काम करने की तैयारी के लिए जापानी भाषा के ये मॉक इंटरव्यू देखें।",
    "① जापानी कंपनियों के मॉक इंटरव्यू", "② होटल और र्योकान इंटरव्यू", "③ चुने गए उम्मीदवारों के असली इंटरव्यू", "④ जापानी सीखने वालों और विदेशियों के लिए",
    "इंटरव्यू अभ्यास"),
  "Japanese": text(
    "選択可能ですが、本当に働く場合JLPT N2が必須です（職種によってはN3, N4で採用される場合もあります）",
    "日本で働く場合は必ず会話力が必要になるため、会話、リスニング、発音の全てあるいは幾つかを選択してください",
    "💼 面接練習", "日本で働くための準備として、面接の動画を見て練習しましょう。",
    "① 日本企業の模擬面接", "② ホテル・旅館の面接", "③ 実際の内定者・面接公開", "④ 日本語学習者・外国人向け",
    "面接練習"),
  "Turkish": text(
    "Bunu seçebilirsiniz, ancak Japonya'da gerçekten çalışmak için JLPT N2 gereklidir (bazı iş türlerinde N3 veya N4 ile de işe alım olabilir).",
    "Japonya'da çalışmak için konuşma becerisi şarttır. Lütfen Konuşma, Dinleme ve Telaffuz seçeneklerinden birkaçını veya tümünü seçin.",
    "💼 İş Görüşmesi Pratiği", "Japonya'da çalışmaya hazırlanmak için bu Japonca deneme mülakatlarını izleyin.",
    "① Japon şirketlerinde deneme mülakatları", "② Otel ve ryokan mülakatları", "③ İşe alınan adayların gerçek mülakatları", "④ Japonca öğrenenler ve yabancılar için",
    "Mülakat pratiği"),
  "Nepali": text(
    "तपाईं यो छान्न सक्नुहुन्छ, तर जापानमा साँच्चै काम गर्न JLPT N2 अनिवार्य छ (केही प्रकारका काममा N3 वा N4 मा पनि भर्ना हुन सक्छ)।",
    "जापानमा काम गर्न कुराकानी गर्ने क्षमता अनिवार्य छ। कृपया कुराकानी, सुनाइ र उच्चारणमध्ये केही वा सबै छान्नुहोस्।",
    "💼 जागिर अन्तर्वार्ता अभ्यास", "जापानमा काम गर्ने तयारीका लागि जापानी भाषाका यी नमुना अन्तर्वार्ता हेर्नुहोस्।",
    "① जापानी कम्पनीका नमुना अन्तर्वार्ता", "② होटल र र्योकान अन्तर्वार्ता", "③ छनोट भएका उम्मेदवारका वास्तविक अन्तर्वार्ता", "④ जापानी सिक्ने र विदेशीका लागि",
    "अन्तर्वार्ता अभ्यास"),
  "Filipino": text(
    "Maaari mo itong piliin, pero para talagang makapagtrabaho sa Japan, kailangan ang JLPT N2 (may ilang uri ng trabaho na tumatanggap ng N3 o N4).",
    "Kailangang-kailangan ang kakayahang makipag-usap para makapagtrabaho sa Japan. Pumili ng ilan o lahat ng Pakikipag-usap, Pakikinig, at Pagbigkas.",
    "💼 Pagsasanay sa Job Interview", "Panoorin ang mga mock interview na ito sa wikang Hapon para makapaghanda sa pagtatrabaho sa Japan.",
    "① Mock interview sa mga kumpanyang Hapon", "② Interview sa hotel at ryokan", "③ Totoong interview ng mga natanggap", "④ Para sa mga nag-aaral ng Nihongo at dayuhan",
    "Pagsasanay sa interview"),
};
