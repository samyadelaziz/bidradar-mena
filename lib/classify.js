import { normalize, containsAny, hasArabic, clamp } from "./text.js";

/* ------------------------------------------------------------------ */
/* Geography                                                           */
/* ------------------------------------------------------------------ */

export const COUNTRIES = [
  { code: "SA", name: "Saudi Arabia", region: "GCC", aliases: ["saudi arabia", "saudi", "ksa", "kingdom of saudi arabia", "السعودية", "المملكة العربية السعودية", "الرياض", "جدة", "الدمام"] },
  { code: "AE", name: "United Arab Emirates", region: "GCC", aliases: ["united arab emirates", "uae", "emirates", "dubai", "abu dhabi", "sharjah", "الامارات", "دبي", "ابوظبي", "الشارقة"] },
  { code: "QA", name: "Qatar", region: "GCC", aliases: ["qatar", "doha", "قطر", "الدوحة"] },
  { code: "KW", name: "Kuwait", region: "GCC", aliases: ["kuwait", "الكويت"] },
  { code: "OM", name: "Oman", region: "GCC", aliases: ["oman", "muscat", "عمان", "مسقط", "سلطنة عمان"] },
  { code: "BH", name: "Bahrain", region: "GCC", aliases: ["bahrain", "manama", "البحرين", "المنامة"] },
  { code: "JO", name: "Jordan", region: "Levant", aliases: ["jordan", "amman", "الاردن", "عمان الاردن"] },
  { code: "LB", name: "Lebanon", region: "Levant", aliases: ["lebanon", "beirut", "لبنان", "بيروت"] },
  { code: "IQ", name: "Iraq", region: "Levant", aliases: ["iraq", "baghdad", "erbil", "basra", "العراق", "بغداد", "اربيل", "البصرة"] },
  { code: "SY", name: "Syria", region: "Levant", aliases: ["syria", "syrian arab republic", "damascus", "سوريا", "دمشق"] },
  { code: "PS", name: "Palestine", region: "Levant", aliases: ["palestine", "west bank", "gaza", "فلسطين", "الضفة الغربية", "غزة"] },
  { code: "YE", name: "Yemen", region: "Levant", aliases: ["yemen", "sanaa", "aden", "اليمن", "صنعاء", "عدن"] },
  { code: "EG", name: "Egypt", region: "North Africa", aliases: ["egypt", "egypt, arab republic of", "cairo", "مصر", "القاهرة"] },
  { code: "LY", name: "Libya", region: "North Africa", aliases: ["libya", "tripoli", "benghazi", "ليبيا", "طرابلس", "بنغازي"] },
  { code: "TN", name: "Tunisia", region: "North Africa", aliases: ["tunisia", "tunis", "تونس"] },
  { code: "DZ", name: "Algeria", region: "North Africa", aliases: ["algeria", "algiers", "الجزائر"] },
  { code: "MA", name: "Morocco", region: "North Africa", aliases: ["morocco", "rabat", "casablanca", "المغرب", "الرباط", "الدار البيضاء"] },
  { code: "TR", name: "Turkey", region: "Other MENA", aliases: ["turkey", "türkiye", "turkiye", "ankara", "istanbul", "تركيا", "أنقرة", "اسطنبول"] },
  { code: "DJ", name: "Djibouti", region: "Other MENA", aliases: ["djibouti", "جيبوتي"] },
  { code: "SD", name: "Sudan", region: "Other MENA", aliases: ["sudan", "khartoum", "السودان", "الخرطوم"] },
  /* Arab states not already covered above */
  { code: "KM", name: "Comoros", region: "Africa", aliases: ["comoros", "comores", "komori", "جزر القمر"] },
  { code: "MR", name: "Mauritania", region: "North Africa", aliases: ["mauritania", "mauritanie", "الموريتانيا", "موريتانيا"] },
  { code: "SO", name: "Somalia", region: "Africa", aliases: ["somalia", "somalie", "mogadishu", "الصومال", "مقديشو"] },

  /* Sub-Saharan Africa */
  /* West Africa */
  { code: "NG", name: "Nigeria", region: "Africa", aliases: ["nigeria", "nigéria", "lagos", "abuja", "نيجيريا"] },
  { code: "GH", name: "Ghana", region: "Africa", aliases: ["ghana", "accra", "غانا"] },
  { code: "SN", name: "Senegal", region: "Africa", aliases: ["senegal", "sénégal", "dakar", "السنغال"] },
  { code: "ML", name: "Mali", region: "Africa", aliases: ["mali", "bamako", "مالي"] },
  { code: "NE", name: "Niger", region: "Africa", aliases: ["niger", "niamey", "النيجر"] },
  { code: "BF", name: "Burkina Faso", region: "Africa", aliases: ["burkina faso", "burkina", "ouagadougou", "بوركينا فاسو"] },
  { code: "BJ", name: "Benin", region: "Africa", aliases: ["benin", "bénin", "porto novo", "cotonou", "بنين"] },
  { code: "TG", name: "Togo", region: "Africa", aliases: ["togo", "lome", "lomé", "توغو"] },
  { code: "CI", name: "Ivory Coast", region: "Africa", aliases: ["ivory coast", "côte d'ivoire", "cote d'ivoire", "cote d ivoire", "côte d ivoire", "abidjan", "ساحل العاج"] },
  { code: "SL", name: "Sierra Leone", region: "Africa", aliases: ["sierra leone", "freetown", "سيراليون"] },
  { code: "LR", name: "Liberia", region: "Africa", aliases: ["liberia", "monrovia", "ليبيريا"] },
  { code: "GN", name: "Guinea", region: "Africa", aliases: ["guinea", "guinée", "conakry", "غينيا"] },
  { code: "GW", name: "Guinea-Bissau", region: "Africa", aliases: ["guinea-bissau", "guinea bissau", "guinée-bissau", "bissau", "غينيا بيساو"] },
  { code: "GM", name: "Gambia", region: "Africa", aliases: ["gambia", "gambie", "banjul", "غامبيا"] },
  { code: "CV", name: "Cape Verde", region: "Africa", aliases: ["cape verde", "cabo verde", "praia", "cap vert", "الرأس الأخضر"] },

  /* East Africa */
  { code: "KE", name: "Kenya", region: "Africa", aliases: ["kenya", "nairobi", "mombasa", "كينيا"] },
  { code: "TZ", name: "Tanzania", region: "Africa", aliases: ["tanzania", "tanzanie", "tanzania, united republic of", "dar es salaam", "zanzibar", "تنزانيا"] },
  { code: "UG", name: "Uganda", region: "Africa", aliases: ["uganda", "kampala", "أوغندا", "اوغندا"] },
  { code: "ET", name: "Ethiopia", region: "Africa", aliases: ["ethiopia", "éthiopie", "addis ababa", "أثيوبيا", "اثيوبيا"] },
  { code: "RW", name: "Rwanda", region: "Africa", aliases: ["rwanda", "kigali", "رواندا"] },
  { code: "BI", name: "Burundi", region: "Africa", aliases: ["burundi", "bujumbura", "gitega", "بوروندي"] },
  { code: "SS", name: "South Sudan", region: "Africa", aliases: ["south sudan", "soudan du sud", "juba", "جنوب السودان"] },
  { code: "ER", name: "Eritrea", region: "Africa", aliases: ["eritrea", "érythrée", "asmara", "إريتريا"] },
  { code: "MG", name: "Madagascar", region: "Africa", aliases: ["madagascar", "antananarivo", "مدغشقر"] },
  { code: "SC", name: "Seychelles", region: "Africa", aliases: ["seychelles", "victoria", "سيشيل"] },
  { code: "MU", name: "Mauritius", region: "Africa", aliases: ["mauritius", "maurice", "port louis", "موريشيوس"] },
  { code: "MZ", name: "Mozambique", region: "Africa", aliases: ["mozambique", "maputo", "موزمبيق"] },
  { code: "MW", name: "Malawi", region: "Africa", aliases: ["malawi", "lilongwe", "ملاوي"] },
  { code: "ZM", name: "Zambia", region: "Africa", aliases: ["zambia", "lusaka", "زامبيا"] },
  { code: "ZW", name: "Zimbabwe", region: "Africa", aliases: ["zimbabwe", "harare", "زيمبابوي"] },

  /* Central Africa */
  { code: "TD", name: "Chad", region: "Africa", aliases: ["chad", "tchad", "n'djamena", "ndjamena", "تشاد"] },
  { code: "CM", name: "Cameroon", region: "Africa", aliases: ["cameroon", "cameroun", "yaounde", "yaoundé", "douala", "الكاميرون"] },
  { code: "CF", name: "Central African Republic", region: "Africa", aliases: ["central african republic", "république centrafricaine", "bangui", "جمهورية أفريقيا الوسطى"] },
  { code: "GA", name: "Gabon", region: "Africa", aliases: ["gabon", "libreville", "الغابون"] },
  { code: "CG", name: "Republic of Congo", region: "Africa", aliases: ["republic of congo", "congo, rep.", "congo-brazzaville", "brazzaville", "الكونغو"] },
  { code: "CD", name: "DR Congo", region: "Africa", aliases: ["dr congo", "democratic republic of congo", "congo, dem. rep.", "drc", "kinshasa", "الكونغو الديمقراطية"] },
  { code: "GQ", name: "Equatorial Guinea", region: "Africa", aliases: ["equatorial guinea", "guinée équatoriale", "malabo", "غينيا الاستوائية"] },
  { code: "ST", name: "São Tomé and Príncipe", region: "Africa", aliases: ["são tomé and príncipe", "sao tome and principe", "são tomé", "sao tome", "são tomé & príncipe", "ساو تومي وبرينسيب"] },

  /* Southern Africa */
  { code: "ZA", name: "South Africa", region: "Africa", aliases: ["south africa", "afrique du sud", "johannesburg", "cape town", "pretoria", "جنوب أفريقيا"] },
  { code: "BW", name: "Botswana", region: "Africa", aliases: ["botswana", "gaborone", "بوتسوانا"] },
  { code: "NA", name: "Namibia", region: "Africa", aliases: ["namibia", "namibie", "windhoek", "ناميبيا"] },
  { code: "LS", name: "Lesotho", region: "Africa", aliases: ["lesotho", "maseru", "ليسوتو"] },
  { code: "SZ", name: "Eswatini", region: "Africa", aliases: ["eswatini", "swaziland", "mbabane", "إسواتيني"] },
  { code: "AO", name: "Angola", region: "Africa", aliases: ["angola", "luanda", "أنغولا"] },
];

const COUNTRY_BY_CODE = new Map(COUNTRIES.map((c) => [c.code, c]));
const COUNTRY_MATCHERS = COUNTRIES.map((country) => ({
  country,
  aliases: country.aliases.map((a) => normalize(a)).filter(Boolean),
}));

export function countryByCode(code) {
  return COUNTRY_BY_CODE.get(String(code || "").toUpperCase()) || null;
}

export function countryFromText(text) {
  const t = normalize(text || "");
  if (!t) return null;
  // Longest aliases first so "saudi arabia" wins over "saudi".
  const flattened = [];
  for (const entry of COUNTRY_MATCHERS) {
    for (const alias of entry.aliases) flattened.push({ country: entry.country, alias });
  }
  flattened.sort((a, b) => b.alias.length - a.alias.length);
  for (const { country, alias } of flattened) {
    if (containsAny(t, [alias])) return country;
  }
  return null;
}

export const REGION_ORDER = ["GCC", "Levant", "North Africa", "Africa", "Other MENA"];

/* ------------------------------------------------------------------ */
/* Categories                                                          */
/* ------------------------------------------------------------------ */

export const CATEGORIES = [
  { id: "Design", label: "Design", color: "#e3a83f" },
  { id: "Supervision", label: "Supervision", color: "#35d0ba" },
  { id: "Design & supervision", label: "Design & supervision", color: "#f0805a" },
  { id: "Feasibility & studies", label: "Feasibility & studies", color: "#8b9dff" },
  { id: "Project management", label: "Project management", color: "#c084fc" },
  { id: "Survey & geotechnical", label: "Survey & geotechnical", color: "#7dd3fc" },
  { id: "Inspection & QA", label: "Inspection & QA", color: "#a3e635" },
  { id: "Advisory & technical assistance", label: "Advisory & technical assistance", color: "#f472b6" },
  { id: "Works & other", label: "Works & other", color: "#94a3b8" },
];

const CATEGORY_COLOR = new Map(CATEGORIES.map((c) => [c.id, c.color]));

export function categoryColor(id) {
  return CATEGORY_COLOR.get(id) || "#94a3b8";
}

const N = (arr) => arr.map((w) => normalize(w)).filter(Boolean);

const K = {
  design: N([
    "design", "architectural", "architecture", "concept design", "detailed design", "design review",
    "bim", "building information modelling", "building information modeling", "masterplan design",
    "تصميم", "تصاميم", "التصميم", "مخططات", "معماري", "معمارية", "دراسات وتصاميم", "تصميم معماري",
    "تصميم هندسي", "مخطط عام", "نموذج معلومات البناء",
    "conception", "études et conception", "etudes et conception", "avant-projet", "projet d exécution", "projet d execution", "dossier d exécution", "dossier d execution", "maîtrise d œuvre", "maitrise d oeuvre", "moe", "bureau d études", "bureau d etudes"
  ]),
  supervision: N([
    "supervision", "site supervision", "construction supervision", "supervising", "resident engineer",
    "clerk of works", "site engineer", "maitrise d oeuvre", "maîtrise d'oeuvre", "control of works",
    "إشراف", "الإشراف", "اشراف", "إشراف هندسي", "الاشراف على التنفيذ", "إشراف على التنفيذ",
    "مهندس مقيم", "مراقبة التنفيذ", "إدارة التنفيذ", "الرقابة على التنفيذ",
    "suivi des travaux", "contrôle des travaux", "controle des travaux", "maîtrise d œuvre", "maitrise d oeuvre", "surveillance des travaux", "suivi de chantier", "opc"
  ]),
  studies: N([
    "feasibility", "feasibility study", "technical study", "economic study", "master plan",
    "strategic study", "assessment study", "options study", "due diligence", "market study",
    "impact study", "environmental impact", "etude", "étude", "études", "plan directeur",
    "دراسة", "دراسات", "جدوى", "دراسة جدوى", "الجدوى", "مخطط عام", "دراسة فنية",
    "دراسة اقتصادية", "دراسة تحليلية", "دراسة بيئية", "دراسات استشارية",
    "تخطيط عمراني", "دراسة تقييم",
    "étude", "études", "etude", "etudes", "étude de faisabilité", "etude de faisabilite", "étude technique", "etude technique", "étude de sol", "etude de sol", "diagnostic", "schéma directeur", "schema directeur", "plan directeur", "évaluation", "evaluation", "expertise", "audit technique", "due diligence", "étude d impact", "etude d impact"
  ]),
  pm: N([
    "project management", "programme management", "program management", "pmo", "pmc",
    "project management office", "construction management", "contract administration", "claims management",
    "إدارة المشروع", "إدارة مشاريع", "ادارة المشاريع", "إدارة البرنامج", "إدارة العقود",
    "إدارة المشاريع", "مكتب إدارة المشاريع", "إدارة البناء", "إدارة تنفيذ",
    "gestion de projet", "gestion de projets", "assistance à maîtrise d ouvrage", "assistance a maitrise d ouvrage", "amo", "coordination", "pilotage", "appui technique"
  ]),
  survey: N([
    "survey", "topographic", "topographical", "geotechnical", "geotech", "soil investigation",
    "site investigation", "quantity survey", "land survey", "gis", "مساحة", "مساحي", "مساحية",
    "طبوغرافي", "طبوغرافية", "جيوتقني", "جيوتقنية", "دراسات التربة", "اختبارات التربة",
    "حصر كميات", "نظم المعلومات الجغرافية",
    "topographie", "géotechnique", "geotechnique", "levé", "leve", "relevé", "releve", "sondage", "étude de sol", "etude de sol", "métré", "metre"
  ]),
  inspection: N([
    "inspection", "testing", "qa qc", "qaqc", "quality assurance", "quality control", "audit",
    "condition assessment", "structural assessment", "forensic", "hse", "safety audit",
    "فحص", "اختبار", "اختبارات", "تدقيق", "ضبط الجودة", "تأمين الجودة", "إدارة الجودة",
    "مراقبة الجودة", "تقييم إنشائي", "تقييم المنشآت", "فحص فني", "تدقيق فني",
    "contrôle", "controle", "inspection", "audit technique", "diagnostic", "expertise", "vérification", "verification"
  ]),
  advisory: N([
    "consultancy", "consulting", "consultant services", "advisory", "technical assistance",
    "assistance technique", "expertise", "adviser", "advisor", "capacity building",
    "استشارات", "استشاري", "استشارية", "مستشار", "خدمات استشارية", "مساعدة تقنية",
    "بناء القدرات", "خبير", "خبراء",
    "conseil", "consultant", "assistance technique", "appui technique"
  ]),
  engineering: N([
    "engineering", "engineer", "civil", "structural", "mechanical", "electrical", "infrastructure",
    "construction", "urban", "transport", "water", "wastewater", "environmental", "geotechnical",
    "engineering consultancy", "engineering consultant",
    "هندسي", "هندسية", "مهندس", "مهندسين", "مدني", "إنشائي", "انشائي", "كهربائي", "كهربائية",
    "ميكانيكي", "ميكانيكية", "بنية تحتية", "البنية التحتية", "طرق", "جسور", "مياه", "صرف صحي",
    "بيئي", "بيئية", "عمراني", "عمرانية", "معماري", "معمارية", "استشاري هندسي", "مكتب استشاري",
    "الاستشارات الهندسية",
    "ingénierie", "ingenierie", "ingénieur", "ingenieur", "génie civil", "genie civil", "travaux publics", "bâtiment", "batiment", "infrastructure", "hydraulique", "assainissement", "voirie", "routes", "ponts", "eau", "électricité", "electricite", "bureau d études", "bureau d etudes"
  ]),
  construction: N([
    "construction", "execution", "rehabilitation", "upgrade", "extension", "civil works",
    "turnkey", "epc", "design and build", "design build", "maintenance", "operation",
    "تنفيذ", "إنشاء", "انشاء", "أعمال مدنية", "اعمال مدنية", "إعادة تأهيل", "اعادة تاهيل",
    "تأهيل", "توسعة", "إحلال", "احلال", "استبدال", "تشغيل", "صيانة", "مقاولات", "مقاول",
    "توريد وتركيب", "تسليم مفتاح",
    "travaux", "construction", "réhabilitation", "rehabilitation", "aménagement", "amenagement", "extension", "rénovation", "renovation", "entretien", "maintenance", "exécution", "execution", "chantier", "fourniture et installation", "réalisation", "realisation"
  ]),
  goods: N([
    "supply", "procurement of goods", "purchase", "equipment", "furniture", "vehicles", "spare parts",
    "medical equipment", "medicines", "devices", "materials", "توريد", "شراء", "أجهزة", "اجهزة",
    "معدات", "مواد", "قطع غيار", "أثاث", "اثاث", "مركبات", "أدوية", "ادوية", "مستلزمات",
    "رخص", "تراخيص", "رخص استخدام", "اشتراك", "اشتراكات", "وسائل السلامة", "أدوات السلامة",
    "توريد وتركيب", "توريد وتنفيذ", "تعبئة", "تعبئه",
    "fourniture", "fournitures", "acquisition", "achat", "équipement", "equipement", "matériel", "materiel", "véhicules", "vehicules", "mobilier", "approvisionnement"
  ]),
  individual: N([
    "individual consultant", "individual consultancy", "individual selection", "specialist",
    "procurement specialist", "financial management specialist", "coordinator", "coordinateur",
    "consultant individuel", "expert individuel", "مستشار فردي", "خبير فردي", "أخصائي", "منسق",
  ]),
  software: N([
    "software", "subscription", "license", "licence", "platform", "application", "source code",
    "system implementation", "cybersecurity", "cyber security", "برنامج", "برامج", "اشتراك", "ترخيص",
    "كود مصدري", "منصة", "منصه", "تطبيق", "نظام معلومات", "نظام إدارة", "نظام الكتروني",
    "أمن سيبراني", "امن سيبراني", "قواعد البيانات", "مستودع البيانات", "مركز المعلومات",
  ]),
  softServices: N([
    "security guard", "guarding", "guards", "cleaning", "catering", "housekeeping",
    "waste collection", "translation", "ترجمة", "حراسات", "حراسة", "أمنية", "امنية", "نظافة",
    "تنظيف", "تموين", "خدمات مساندة", "عمالة",
  ]),
  nonEngineering: N([
    "رأس المال البشري", "الموارد البشرية", "إدارة الأزمات", "استمرارية الأعمال",
    "الحوكمة", "الامتثال", "grc", "النظام الرقابي", "التوظيف", "الابتعاث",
    "ressources humaines", "capital humain", "gouvernance", "conformité", "conformite", "recrutement"
  ]),
  competition: N([
    "منافسة رمضانية", "مسابقة", "جائزة", "جوائز", "هاكاثون", "design competition", "competition",
    "concours", "appel à projets", "appel a projets"
  ]),
  training: N([
    "training", "workshop", "course", "capacity building programme", "تدريب", "برنامج تدريبي",
    "دورة تدريبية", "ورشة عمل", "برامج",
    "formation", "atelier", "séminaire", "seminaire"
  ]),
  gov: N([
    "ministry", "authority", "municipality", "government", "commission", "council", "agency",
    "public works", "وزارة", "هيئة", "أمانة", "امانة", "بلدية", "حكومة", "مجلس", "جهة حكومية",
    "الجهة الحكومية", "مؤسسة حكومية", "ديوان",
    "ministère", "ministere", "municipalité", "municipalite", "commune", "administration", "collectivité", "collectivite", "gouvernement"
  ]),
};

const SECTORS = [
  { id: "Water & wastewater", words: N(["water", "wastewater", "sewer", "sewage", "desalination", "irrigation", "dam", "reservoir", "stormwater", "مياه", "المياه", "صرف صحي", "الصرف الصحي", "تحلية", "محطة معالجة", "معالجة المياه", "سد", "ري", "الري", "سيول", "أمطار"]) },
  { id: "Transport", words: N(["transport", "road", "roads", "highway", "bridge", "tunnel", "rail", "railway", "metro", "airport", "port", "maritime", "logistics", "طرق", "الطرق", "جسور", "الجسور", "أنفاق", "انفاق", "سكك حديد", "القطارات", "مترو", "مطار", "المطارات", "ميناء", "الموانئ", "نقل", "النقل", "لوجستيات"]) },
  { id: "Energy", words: N(["energy", "power", "electricity", "solar", "wind", "renewable", "substation", "transmission line", "grid", "generation", "طاقة", "الطاقة", "كهرباء", "الكهرباء", "شمسية", "طاقة شمسية", "رياح", "متجددة", "محطة توليد", "نقل الطاقة", "شبكة كهرباء", "محطة فرعية"]) },
  { id: "Oil & gas", words: N(["oil", "gas", "petroleum", "refinery", "pipeline", "upstream", "downstream", "نفط", "النفط", "غاز", "الغاز", "بترول", "مصفاة", "أنابيب", "انابيب", "تنقيب"]) },
  { id: "Health", words: N(["health", "hospital", "clinic", "medical", "healthcare", "pharmacy", "صحة", "الصحة", "صحي", "مستشفى", "المستشفيات", "عيادة", "عيادات", "طبي", "طبية", "مركز صحي"]) },
  { id: "Education", words: N(["education", "school", "university", "college", "campus", "training centre", "training center", "تعليم", "التعليم", "مدرسة", "المدارس", "جامعة", "الجامعات", "كلية", "حرم جامعي", "تدريب", "مركز تدريب"]) },
  { id: "Buildings & facilities", words: N(["building", "buildings", "facility", "facilities", "housing", "residential", "tower", "complex", "headquarters", "rehabilitation of building", "مبنى", "المبنى", "مباني", "منشأة", "منشآت", "إسكان", "اسكان", "سكن", "برج", "مجمع", "مقر", "إعادة تأهيل مبنى"]) },
  { id: "Urban planning", words: N(["urban planning", "urban development", "master plan", "city planning", "land use", "spatial plan", "new city", "تخطيط عمراني", "التخطيط العمراني", "مخطط عام", "تطوير حضري", "تطوير عمراني", "استخدامات الأراضي", "مدينة جديدة", "مدن"]) },
  { id: "ICT & digital", words: N(["ict", "information technology", "digital", "software", "data center", "telecom", "telecommunications", "cyber", "smart city", "اتصالات", "تقنية المعلومات", "تكنولوجيا المعلومات", "رقمي", "تحول رقمي", "برمجيات", "مركز بيانات", "أمن سيبراني", "مدينة ذكية"]) },
  { id: "Environment", words: N(["environment", "climate", "sustainability", "pollution", "biodiversity", "conservation", "green", "بيئة", "البيئة", "بيئي", "مناخ", "المناخ", "استدامة", "الاستدامة", "تلوث", "تنوع بيولوجي", "تشجير"]) },
  { id: "Tourism & heritage", words: N(["tourism", "heritage", "museum", "leisure", "entertainment", "hospitality", "سياحة", "السياحة", "تراث", "التراث", "متحف", "متاحف", "ترفيه", "ضيافة", "مواقع أثرية"]) },
  { id: "Industry & mining", words: N(["industrial", "factory", "manufacturing", "mining", "quarry", "صناعة", "الصناعة", "مصنع", "تصنيع", "تعدين", "التعدين", "محجر", "محاجر"]) },
  { id: "Agriculture", words: N(["agriculture", "agricultural", "crop", "livestock", "fisheries", "زراعة", "الزراعة", "زراعي", "محاصيل", "ثروة حيوانية", "أسماك", "مزارع"]) },
  { id: "Security & safety", words: N(["security", "safety", "surveillance", "protection", "emergency", "أمن", "الأمن", "سلامة", "السلامة", "حماية", "مراقبة", "طوارئ"]) },
  /* Construction & engineering sectors */
  { id: "Construction & civil works", words: N(["civil works", "construction works", "building construction", "construction project", "housing construction", "تشييد", "أعمال إنشائية", "بناء", "بنايات", "تنفيذ مشروع", "construction générale", "travaux de construction"]) },
  { id: "Structural engineering", words: N(["structural engineering", "structural design", "structural analysis", "steel structure", "concrete structure", "load bearing", "هندسة إنشائية", "تصميم إنشائي", "إنشائيات", "génie civil structure", "structure"]) },
  { id: "Geotechnical & foundations", words: N(["geotechnical", "foundation", "foundations", "pile", "piling", "soil investigation", "site investigation", "slope stability", "tunnelling", "جيوتقنية", "أساسات", "خوازيق", "تربة", "دراسة تربة", "géotechnique", "étude de sol"]) },
  { id: "Roads & highways", words: N(["road construction", "road rehabilitation", "highway", "highways", "pavement", "asphalt", "urban roads", "roads", "road", "طريق", "طرق", "رصف", "إسفلت", "ترقية الطرق", "أعمال طرق", "route", "routes", "voirie", "chaussée", "voie", "طريقة"]) },
  { id: "Bridges & tunnels", words: N(["bridge", "bridges", "tunnel", "tunnels", "underpass", "overpass", "flyover", "viaduct", "جسر", "جسور", "نفق", "أنفاق", "pont", "ponts", "passerelle"]) },
  { id: "Rail & transit", words: N(["rail", "railway", "railroad", "metro", "subway", "light rail", "tram", "transit", "railway station", "سكك حديدية", "قطار", "مترو", "ترام", "محطة قطار", "نقل عام", "ferroviaire"]) },
  { id: "Airports & aviation", words: N(["airport", "airfield", "runway", "aviation", "air traffic", "terminal", "مطار", "مطارات", "مدرج", "طيران", "منشأة طيران", "aéroport", "aérodrome"]) },
  { id: "Ports & maritime", words: N(["harbour", "harbor", "quay", "dock", "jetty", "wharf", "navigation", "port", "ports", "ميناء", "موانئ", "رصيف", "مرفأ", "ملاحة", "مائي", "portuaire", "quai"]) },
  { id: "Drainage & flood control", words: N(["drainage", "flood", "flood control", "stormwater", "storm drain", "sewerage", "culvert", "retention pond", "قنوات صرف", "تصريف", "فيضان", "منشآت الصرف", "مصارف", "drainage pluvial", "assainissement"]) },
  { id: "Power generation", words: N(["power plant", "turbine", "boiler", "cogeneration", "combined cycle", "nuclear", "توليد كهرباء", "محطة توليد", "مولد", "طاقة نووية", "centrale électrique", "centrale thermique"]) },
  { id: "Renewable energy", words: N(["solar", "photovoltaic", "wind farm", "wind turbine", "renewable", "battery storage", "hydropower", "biomass", "green hydrogen", "طاقة شمسية", "طاقة رياح", "طاقة متجددة", "خلايا شمسية", "طاقة هيدروجين", "énergies renouvelables", "photovoltaïque", "solaire"]) },
  { id: "Transmission & distribution", words: N(["transmission", "distribution network", "substation", "feeder", "transmission line", "distribution", "خطوط نقل", "شبكة توزيع", "محطة فرعية", "نقل كهرباء", "توزيع كهرباء", "réseau de distribution"]) },
  { id: "Building construction", words: N(["commercial building", "office building", "school building", "hospital building", "residential", "construction of building", "building works", "fit-out", "interior works", "مبنى تجاري", "مبنى إداري", "سكني", "تجهيزات داخلية", "تشطيبات", "bâtiment", "construction immobilière"]) },
  { id: "Housing & real estate", words: N(["housing", "housing development", "real estate", "housing project", "homes", "apartments", "social housing", "إسكان", "مشروع إسكان", "عقارات", "شقق", "سكن", "مساكن", "مشاريع سكنية", "immobilier", "logements"]) },
  { id: "Industrial & manufacturing", words: N(["industrial", "factory", "manufacturing", "industrial zone", "workshop", "مصنع", "صناعي", "منطقة صناعية", "ورشة", "تصنيع", "industrie", "usine"]) },
  { id: "Maritime & offshore", words: N(["offshore", "marine", "coastal", "shipbuilding", "offshore platform", "subsea", "dredging", "قبالة", "بحري", "رمل بحري", "أعمال بحرية", "حفر بحري", "offshore", "maritime"]) },
  { id: "Mining & quarrying", words: N(["mining", "quarry", "quarrying", "open pit", "ore", "mineral processing", "محجر", "تعدين", "منجم", "معالجة معادن", "mines", "carrière"]) },
  { id: "Tunnelling & underground", words: N(["tunnelling", "underground", "cavern", "shaft", "نفق", "أنفاق", "حفر أنفاق", "تحت الأرض", "travaux souterrains"]) },
];

/* ------------------------------------------------------------------ */
/* Classification                                                      */
/* ------------------------------------------------------------------ */

function sectorFor(text) {
  for (const sector of SECTORS) {
    if (containsAny(text, sector.words)) return sector.id;
  }
  return "General";
}

/**
 * Score a tender for a consulting-engineering firm that sells design,
 * supervision, studies and project-management services.
 *
 * @returns {{category:string, sector:string, score:number, engineering:boolean,
 *            reasons:string[], tags:string[], language:string}}
 */
export function classify({ title = "", description = "", activity = "", client = "", method = "", extra = "" } = {}) {
  // The client name must not feed scope matching: "بلدية الخبراء" is not a
  // consultancy and "هيئة المساحة" is not a survey scope. It is only used for
  // the public-sector signal and the sector guess.
  const titleText = normalize([title, activity].filter(Boolean).join(" \n "));
  const clientText = normalize(client || "");
  const descText = normalize([description, extra].filter(Boolean).join(" \n "));

  const inTitle = (key) => containsAny(titleText, K[key]);
  const inDesc = (key) => containsAny(descText, K[key]);

  // Scope words in the title/activity are authoritative, but a specific description
  // can still reveal design/supervision scope for generic titles. Description-only
  // signals are weighted lower and never trigger goods/works penalties on their own.
  const t = {
    design: inTitle("design"),
    supervision: inTitle("supervision"),
    studies: inTitle("studies"),
    pm: inTitle("pm"),
    survey: inTitle("survey"),
    inspection: inTitle("inspection"),
    advisory: inTitle("advisory"),
  };
  const d = {
    design: inDesc("design"),
    supervision: inDesc("supervision"),
    studies: inDesc("studies"),
    pm: inDesc("pm"),
    survey: inDesc("survey"),
    inspection: inDesc("inspection"),
    advisory: inDesc("advisory"),
  };

  const design = t.design || d.design;
  const supervision = t.supervision || d.supervision;
  const studies = t.studies || d.studies;
  const pm = t.pm || d.pm;
  const survey = t.survey || d.survey;
  const inspection = t.inspection || d.inspection;
  const advisory = t.advisory || d.advisory;

  const engineering = inTitle("engineering");
  const construction = inTitle("construction");
  const goods = inTitle("goods");
  const software = inTitle("software");
  const softServices = inTitle("softServices");
  const training = inTitle("training");
  const individual = inTitle("individual") || normalize(method).includes("individual");
  const nonEngineering = inTitle("nonEngineering") || inDesc("nonEngineering");
  const competition = inTitle("competition") || inDesc("competition");
  const government = inTitle("gov") || inDesc("gov") || containsAny(clientText, K.gov);

  let category = "Works & other";
  if (design && supervision) category = "Design & supervision";
  else if (supervision) category = "Supervision";
  else if (design) category = "Design";
  else if (studies) category = "Feasibility & studies";
  else if (pm) category = "Project management";
  else if (survey) category = "Survey & geotechnical";
  else if (inspection) category = "Inspection & QA";
  else if (advisory) category = "Advisory & technical assistance";

  const reasons = [];
  let score = 34;

  if (design) { score += t.design ? 24 : 10; reasons.push("Design scope"); }
  if (supervision) { score += t.supervision ? 30 : 12; reasons.push("Supervision scope"); }
  if (design && supervision) { score += 10; reasons.push("Design + site supervision"); }
  if (studies) { score += t.studies ? 24 : 10; reasons.push("Study / feasibility scope"); }
  if (pm) { score += t.pm ? 20 : 8; reasons.push("Project management scope"); }
  if (survey) { score += t.survey ? 18 : 8; reasons.push("Survey / geotechnical scope"); }
  if (inspection) { score += t.inspection ? 14 : 6; reasons.push("Inspection / QA scope"); }
  if (advisory) { score += t.advisory ? 12 : 6; reasons.push("Advisory / technical assistance"); }
  if (engineering) { score += 10; reasons.push("Engineering keywords"); }
  else if (inDesc("engineering")) { score += 5; }
  if (government) { score += 4; reasons.push("Government / public client"); }

  const consultingScope = design || supervision || studies || pm || survey || inspection || advisory;
  const designBuild = containsAny(
    titleText,
    N(["design and build", "design build", "تصميم وتنفيذ", "تصميم و تنفيذ", "تصميم وتشييد"])
  );

  if (designBuild) {
    score -= 18;
    reasons.push("Design-build works contract — lower fit");
    category = "Works & other";
  }

  // Supply, licences and spare parts are not consultancy, even when the title
  // mentions design software or testing.
  if (goods) {
    score -= 34;
    reasons.push("Goods / supply led — lower fit");
    if (!supervision && !studies && !pm && !advisory) category = "Works & other";
  }
  if (construction && !consultingScope) { score -= 22; reasons.push("Construction execution — lower fit"); }
  if (software && !design && !supervision) {
    score -= 34;
    reasons.push("Software / system scope — lower fit");
    if (!pm) category = "Advisory & technical assistance";
  }
  if (softServices && !design && !supervision && !studies) {
    score -= 30;
    reasons.push("Facility / soft services — lower fit");
  }
  if (training && !design && !supervision && !studies) {
    score -= 12;
    reasons.push("Training programme — lower fit");
  }
  if (individual) {
    score -= 38;
    reasons.push("Individual consultant role — firm fit low");
    if (!design && !supervision) category = "Advisory & technical assistance";
  }

  // Human-capital, governance and crisis-management advisory work is not
  // consulting engineering. Keep it in the cache but below the default cut.
  if (nonEngineering && !engineering) {
    if (inTitle("nonEngineering")) {
      score = Math.min(score - 26, 42);
    } else if (!design && !supervision && !studies && !pm && !survey) {
      score -= 26;
    }
    reasons.push("Non-engineering advisory focus — lower fit");
  }

  // Awards, hackathons and community competitions are grants, not tenders for
  // design or supervision services.
  if (competition) {
    score = Math.min(score - 28, 42);
    category = "Works & other";
    reasons.push("Competition / grant programme — lower fit");
  }

  // A tender with no consulting scope at all is a supply or works contract.
  // Keep it in the cache, but below the default fit threshold.
  if (!consultingScope) {
    score = Math.min(score, 42);
    reasons.push("No design / supervision / study scope — lower fit");
  }

  // Pure maintenance/operation contracts are rarely design consultancies.
  if (
    /(^|\s)(صيانه|تشغيل|نظافه|maintenance|operation)(\s|$)/.test(`${titleText} ${descText}`) &&
    !design && !supervision && !studies && !pm
  ) {
    score -= 24;
    reasons.push("O&M focus — lower fit");
  }

  score = Math.round(clamp(score, 3, 98));

  if (!reasons.length) reasons.push("General procurement — review scope");

  const tags = [];
  if (design) tags.push("Design");
  if (supervision) tags.push("Supervision");
  if (studies) tags.push("Studies");
  if (pm) tags.push("PMO");
  if (survey) tags.push("Survey");
  if (inspection) tags.push("QA/QC");
  if (advisory) tags.push("Advisory");
  if (government) tags.push("Public sector");
  if (construction) tags.push("Works");
  if (goods) tags.push("Supply");

  return {
    category,
    sector: sectorFor(`${titleText} ${descText} ${clientText}`),
    score,
    engineering: score >= 45,
    reasons: [...new Set(reasons)].slice(0, 7),
    tags: [...new Set(tags)].slice(0, 5),
    language: hasArabic([title, description, activity, client].join(" ")) ? "ar" : "en",
  };
}

export function fitLabel(score) {
  if (score >= 75) return "Strong fit";
  if (score >= 60) return "Good fit";
  if (score >= 45) return "Possible fit";
  return "Low fit";
}

export function categoryById(id) {
  return CATEGORIES.find((c) => c.id === id) || null;
}
