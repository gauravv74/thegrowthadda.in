// Our own broad tender groups. GeM has thousands of item categories; each saved bid is put in one of these
// from its GeM category name (longest matching word wins), and the AI reader can correct it after reading the PDF.
// The browser gets this list from /api/tenders?stats=1, so add or rename groups only here.
const CATEGORIES = [
  { id: 'furniture', label: 'Furniture', emoji: '🪑', words: ['furniture', 'chair', 'table', 'almirah', 'cupboard', 'desk', 'sofa', 'bench', 'bed', 'mattress', 'cot', 'rack', 'workstation', 'locker', 'stool', 'podium', 'wardrobe', 'filing cabinet', 'shelving', 'shelf', 'dual desk', 'bunk bed', 'modular furniture', 'storage cabinet', 'steel cabinet'] },
  { id: 'it', label: 'Computers & IT', emoji: '💻', words: ['computer', 'laptop', 'laptop - notebook', 'desktop', 'server', 'printer', 'scanner', 'toner', 'cartridge', 'ups', 'online ups', 'monitor', 'keyboard', 'mouse', 'software', 'tablet computer', 'projector', 'interactive panel', 'smart board', 'network switch', 'router', 'firewall', 'hard disk', 'pen drive', 'storage device', 'all in one pc', 'multifunction machine', 'mfm', 'photocopier', 'workstation pc', 'thin client', 'wifi', 'access point', 'rack server', 'licence', 'license'] },
  { id: 'cctv', label: 'CCTV & Security', emoji: '📹', words: ['cctv', 'camera', 'ip camera', 'nvr', 'dvr', 'video recorder', 'surveillance', 'access control', 'biometric', 'metal detector', 'baggage scanner', 'boom barrier', 'intrusion', 'video door'] },
  { id: 'electrical', label: 'Electrical & Lighting', emoji: '💡', words: ['led', 'light', 'luminaire', 'lamp', 'fan', 'cable', 'wire', 'transformer', 'generator', 'diesel generator', 'dg set', 'inverter', 'battery', 'solar', 'solar panel', 'switchgear', 'mcb', 'electrical', 'street light', 'high mast', 'stabilizer', 'panel board', 'earthing', 'motor', 'pump', 'submersible pump'] },
  { id: 'appliances', label: 'AC & Appliances', emoji: '❄️', words: ['air conditioner', 'split air conditioner', 'cooler', 'air cooler', 'refrigerator', 'water cooler', 'water purifier', 'water dispenser', 'geyser', 'water heater', 'room heater', 'washing machine', 'microwave', 'television', 'led tv', 'smart tv', 'induction', 'kitchen appliance', 'vacuum cleaner', 'air purifier'] },
  { id: 'medical', label: 'Medical & Hospital', emoji: '🩺', words: ['medical', 'surgical', 'hospital', 'medicine', 'drug', 'injection', 'syringe', 'glove', 'surgical gloves', 'mask', 'diagnostic', 'reagent', 'test kit', 'x-ray', 'x ray', 'ecg', 'ventilator', 'oxygen', 'oxygen cylinder', 'bandage', 'operating table', 'hospital bed', 'patient', 'dental', 'pharma', 'ayurvedic', 'catheter', 'suture', 'cotton', 'gauze', 'stethoscope', 'blood', 'ultrasound', 'defibrillator', 'autoclave', 'wheel chair', 'wheelchair', 'stretcher', 'pulse oximeter'] },
  { id: 'manpower', label: 'Manpower & Facility', emoji: '👷', words: ['manpower', 'outsourcing', 'manpower outsourcing', 'security service', 'security manpower', 'security guard', 'guard', 'housekeeping', 'facility management', 'cleaning service', 'sanitation service', 'cleaning, sanitation', 'data entry', 'operator', 'staff', 'gardening', 'horticulture service', 'pest control', 'lift operation', 'maintenance service'] },
  { id: 'vehicles', label: 'Vehicles & Transport', emoji: '🚗', words: ['vehicle', 'hiring of vehicle', 'cab', 'taxi', 'cab & taxi', 'bus', 'car', 'truck', 'ambulance', 'tyre', 'tyres', 'two wheeler', 'motorcycle', 'scooter', 'tractor', 'transportation', 'logistics', 'courier', 'goods transport', 'loading', 'e-rickshaw', 'electric vehicle', 'trailer', 'tanker'] },
  { id: 'stationery', label: 'Stationery & Printing', emoji: '📎', words: ['paper', 'copier paper', 'a4 paper', 'stationery', 'pen', 'ball pen', 'register', 'file folder', 'file cover', 'envelope', 'printing', 'printing service', 'diary', 'calendar', 'stamp', 'stapler', 'marker', 'highlighter', 'book', 'books', 'exercise book', 'note book', 'letter head', 'visiting card', 'id card', 'banner', 'flex'] },
  { id: 'cleaning', label: 'Cleaning Supplies', emoji: '🧴', words: ['phenyl', 'detergent', 'broom', 'mop', 'sanitizer', 'hand sanitizer', 'disinfectant', 'cleaning material', 'toilet cleaner', 'floor cleaner', 'soap', 'hand wash', 'garbage bag', 'dustbin', 'tissue', 'toilet paper', 'naphthalene', 'room freshener', 'bleaching powder'] },
  { id: 'construction', label: 'Construction & Repair', emoji: '🏗️', words: ['construction', 'civil', 'civil work', 'repair', 'renovation', 'cement', 'steel', 'tmt', 'paint', 'painting', 'plumbing', 'tiles', 'road', 'building', 'waterproofing', 'pipe', 'sanitary', 'brick', 'sand', 'aggregate', 'fabrication', 'roofing', 'false ceiling', 'flooring', 'interior', 'glass', 'aluminium', 'door', 'window', 'tank'] },
  { id: 'textiles', label: 'Uniforms & Textiles', emoji: '👕', words: ['uniform', 'cloth', 'fabric', 'blanket', 'bedsheet', 'bed sheet', 'towel', 'shoe', 'shoes', 'boot', 'boots', 'jacket', 'tent', 'curtain', 'linen', 'shirt', 'trouser', 'saree', 'sweater', 'raincoat', 'socks', 'cap', 'tarpaulin', 'pillow', 'quilt', 'mosquito net', 'durrie', 'carpet', 'mat'] },
  { id: 'food', label: 'Food & Catering', emoji: '🍱', words: ['food', 'catering', 'catering service', 'ration', 'rice', 'wheat', 'atta', 'dal', 'milk', 'meal', 'mess', 'grocery', 'tea', 'coffee', 'biscuit', 'sugar', 'edible oil', 'spices', 'fruit', 'vegetable', 'egg', 'snacks', 'packaged drinking water', 'mineral water', 'canteen'] },
  { id: 'education', label: 'Lab, School & Sports', emoji: '🔬', words: ['laboratory', 'lab', 'lab equipment', 'chemical', 'chemicals', 'microscope', 'glassware', 'educational', 'teaching aid', 'sports', 'sports goods', 'gym', 'fitness', 'playground', 'school', 'musical instrument', 'science kit', 'robotics', 'library', 'trophy', 'cricket', 'football', 'volleyball', 'badminton', 'carrom', 'chess', 'yoga mat'] },
  { id: 'safety', label: 'Fire & Safety', emoji: '🧯', words: ['fire extinguisher', 'fire alarm', 'fire fighting', 'fire hydrant', 'fire safety', 'smoke detector', 'helmet', 'safety helmet', 'ppe', 'safety shoes', 'reflective jacket', 'life jacket', 'first aid', 'safety equipment', 'fire'] },
  { id: 'agriculture', label: 'Agriculture & Garden', emoji: '🌾', words: ['seed', 'seeds', 'fertilizer', 'fertiliser', 'pesticide', 'insecticide', 'agriculture', 'agricultural', 'irrigation', 'sprayer', 'drip', 'plant', 'saplings', 'manure', 'cattle feed', 'animal feed', 'garden', 'lawn mower'] },
  { id: 'services', label: 'Consulting & Services', emoji: '🧾', words: ['consultancy', 'consultant', 'audit', 'auditing', 'software development', 'website', 'web development', 'training', 'survey', 'insurance', 'event management', 'event', 'advertisement', 'manpower training', 'annual maintenance', 'amc', 'comprehensive maintenance'], weak: ['hiring of', 'rental', 'service', 'services', 'management'] },
  { id: 'other', label: 'Other', emoji: '📦', words: [] },
];

const IDS = CATEGORIES.map((c) => c.id);
const BY_ID = Object.fromEntries(CATEGORIES.map((c) => [c.id, c]));

// One regex per word: whole words only, plural "s"/"es" allowed ("ups" must not match "groups").
const RULES = [];
for (const c of CATEGORIES) {
  // "weak" words (service, rental…) only decide when nothing more specific matched.
  for (const [w, weak] of c.words.map((x) => [x, false]).concat((c.weak || []).map((x) => [x, true]))) {
    const body = w.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
    RULES.push({ id: c.id, len: weak ? 0.5 : w.length, re: new RegExp('(^|[^a-z0-9])' + body + '(s|es)?(?=$|[^a-z0-9])') });
  }
}

// GeM category name (e.g. "Split Air Conditioner, Wall Mount Type (V3)") → our group id.
// The longest matching word wins, so "operating table" is Medical, not Furniture.
function categorize(text) {
  const t = String(text || '').toLowerCase();
  if (!t) return 'other';
  let best = null;
  for (const r of RULES) if ((!best || r.len > best.len) && r.re.test(t)) best = r;
  return best ? best.id : 'other';
}

const publicList = () => CATEGORIES.map(({ id, label, emoji }) => ({ id, label, emoji }));

const STATES = ['Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chhattisgarh', 'Goa', 'Gujarat', 'Haryana', 'Himachal Pradesh', 'Jharkhand',
  'Karnataka', 'Kerala', 'Madhya Pradesh', 'Maharashtra', 'Manipur', 'Meghalaya', 'Mizoram', 'Nagaland', 'Odisha', 'Punjab', 'Rajasthan', 'Sikkim',
  'Tamil Nadu', 'Telangana', 'Tripura', 'Uttar Pradesh', 'Uttarakhand', 'West Bengal', 'Delhi', 'Jammu and Kashmir', 'Ladakh', 'Chandigarh',
  'Puducherry', 'Andaman and Nicobar Islands', 'Dadra and Nagar Haveli and Daman and Diu', 'Lakshadweep'];
const STATE_BY_LOW = Object.fromEntries(STATES.map((n) => [n.toLowerCase(), n]));
Object.assign(STATE_BY_LOW, { up: 'Uttar Pradesh', mp: 'Madhya Pradesh', ap: 'Andhra Pradesh', hp: 'Himachal Pradesh', uk: 'Uttarakhand', wb: 'West Bengal', tn: 'Tamil Nadu', jk: 'Jammu and Kashmir', 'j&k': 'Jammu and Kashmir', orissa: 'Odisha', 'new delhi': 'Delhi', 'nct of delhi': 'Delhi', 'andaman and nicobar': 'Andaman and Nicobar Islands', 'dadra and nagar haveli': 'Dadra and Nagar Haveli and Daman and Diu', 'daman and diu': 'Dadra and Nagar Haveli and Daman and Diu', pondicherry: 'Puducherry', uttaranchal: 'Uttarakhand' });
// "maharashtra" / "UP" → "Maharashtra" / "Uttar Pradesh", so every saved place uses one spelling.
const stateName = (s) => {
  const k = String(s || '').trim().toLowerCase().replace(/\s*&\s*/g, ' and ').replace(/\s+/g, ' ');
  return STATE_BY_LOW[k] || STATE_BY_LOW[k.replace(/ islands$/, '')] || String(s || '').trim();
};

const DISTRICTS = require('./_districts');

// The buyer's place from its own name, for bids saved without a GeM location search:
// "Science & Technology Department Bihar" → Bihar, "Municipal Corporation of Greater Mumbai" → Maharashtra, Mumbai.
// Only state names and district names found in one state alone (5+ letters) count, so a guess is rarely wrong.
const SKIP = new Set(['krishna', 'narmada', 'central delhi', 'new delhi', 'north goa', 'south goa', 'nicobar', 'siang', 'kamrup', 'bastar', 'mandi', 'lakshadweep', 'chandigarh', 'puducherry', 'jammu']);
const ALIAS = { mumbai: ['Maharashtra', 'Mumbai City'], bombay: ['Maharashtra', 'Mumbai City'], bangalore: ['Karnataka', 'Bengaluru Urban'], bengaluru: ['Karnataka', 'Bengaluru Urban'], calcutta: ['West Bengal', 'Kolkata'], madras: ['Tamil Nadu', 'Chennai'], gurgaon: ['Haryana', 'Gurugram'], noida: ['Uttar Pradesh', 'Gautam Buddha Nagar'], allahabad: ['Uttar Pradesh', 'Prayagraj'], vizag: ['Andhra Pradesh', 'Visakhapatnam'], trivandrum: ['Kerala', 'Thiruvananthapuram'], mysore: ['Karnataka', 'Mysuru'], belgaum: ['Karnataka', 'Belagavi'], mangalore: ['Karnataka', 'Dakshina Kannada'], cochin: ['Kerala', 'Ernakulam'], kochi: ['Kerala', 'Ernakulam'], baroda: ['Gujarat', 'Vadodara'], bhubaneswar: ['Odisha', 'Khordha'], guwahati: ['Assam', 'Kamrup Metropolitan'], dehradun: ['Uttarakhand', 'Dehradun'], pune: ['Maharashtra', 'Pune'], agra: ['Uttar Pradesh', 'Agra'], kota: ['Rajasthan', 'Kota'] };
const seen = {};
for (const [st, ds] of Object.entries(DISTRICTS)) for (const d of ds) (seen[d.toLowerCase()] = seen[d.toLowerCase()] || []).push([st, d]);
const WORDS = [];
for (const st of STATES) WORDS.push([st.toLowerCase(), st, null]);
for (const [k, v] of Object.entries(seen)) if (v.length === 1 && k.length >= 5 && !SKIP.has(k)) WORDS.push([k, v[0][0], v[0][1]]);
for (const [k, v] of Object.entries(ALIAS)) WORDS.push([k, v[0], v[1]]);
WORDS.sort((a, b) => b[0].length - a[0].length);
const WORD_RE = WORDS.map(([w, st, d]) => [new RegExp('(^|[^a-z])' + w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+') + '([^a-z]|$)'), st, d]);

function placeFromBuyer(...names) {
  const t = names.filter(Boolean).join(' | ').toLowerCase().replace(/jammu,? kashmir and ladakh affairs/g, '');
  if (!t) return null;
  let state = null, city = null;
  for (const [re, st, d] of WORD_RE) {
    if (!re.test(t)) continue;
    if (state && st !== state) continue;
    state = st;
    if (d && !city) city = d;
  }
  return state ? { state, city } : null;
}

module.exports = { CATEGORIES, IDS, BY_ID, categorize, publicList, STATES, stateName, DISTRICTS, placeFromBuyer };
