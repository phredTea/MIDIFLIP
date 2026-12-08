const express = require('express');
const multer = require('multer');
const fs = require('fs');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;
const ADMIN_PASSWORD = 'flipit';

const DATA_FILE = path.join(__dirname, 'data.json');
const UPLOAD_DIR = path.join(__dirname, 'public', 'uploads');

if (!fs.existsSync(UPLOAD_DIR)) {
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
}

function loadData() {
  if (!fs.existsSync(DATA_FILE)) {
    const initialData = {
      currentRound: {
        id: 'round-01',
        roundLabel: 'Round 01',
        title: 'Starter Loop',
        type: 'MIDI',
        description:
          'This round gives you an 8-bar melodic progression with no genre restrictions. Flip it into lo-fi, trap, house, rock, or ambient—just keep the core melody recognizable somewhere in your arrangement.',
        bpm: 'Any Tempo',
        midiUrl: '',
        midiName: 'No file uploaded yet'
      },
      pastRounds: [],
      submissions: []
    };
    fs.writeFileSync(DATA_FILE, JSON.stringify(initialData, null, 2));
    return initialData;
  }
  return JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
}

function saveData(data) {
  fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2));
}

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, UPLOAD_DIR),
  filename: (req, file, cb) => {
    const cleanName = file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_');
    cb(null, `${Date.now()}-${cleanName}`);
  }
});
const upload = multer({ storage });

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// ================= PUBLIC API ROUTES =================

app.get('/api/state', (req, res) => {
  const data = loadData();
  const pastRoundIds = new Set(data.pastRounds.map((r) => r.id));

  // Only expose audio files from PAST rounds (and only featured ones)
  const pastFeaturedSubmissions = data.submissions.filter(
    (s) => pastRoundIds.has(s.roundId) && s.featured
  );

  // For the ACTIVE round, only send producer name & DAW (no audioUrl or trackTitle leaked)
  const activeParticipants = data.submissions
    .filter((s) => s.roundId === data.currentRound.id)
    .map((s) => ({
      studentName: s.studentName,
      dawUsed: s.dawUsed
    }));

  res.json({
    currentRound: data.currentRound,
    pastRounds: data.pastRounds,
    featuredSubmissions: pastFeaturedSubmissions,
    activeParticipants
  });
});

app.post('/api/submit', upload.single('audioFile'), (req, res) => {
  const { studentName, trackTitle, dawUsed, trackLink } = req.body;
  const audioUrl = req.file ? `/uploads/${req.file.filename}` : trackLink;

  if (!studentName || !audioUrl) {
    return res.status(400).json({ error: 'Name and either a file or link are required.' });
  }

  const data = loadData();
  const newSubmission = {
    id: `sub-${Date.now()}`,
    roundId: data.currentRound.id,
    roundLabel: data.currentRound.roundLabel,
    roundTitle: data.currentRound.title,
    studentName,
    trackTitle: trackTitle || `${studentName}'s Flip`,
    dawUsed: dawUsed || 'Unknown DAW',
    audioUrl,
    isFile: Boolean(req.file),
    featured: true, // Auto-featured once the round ends; you can still unfeature in admin
    submittedAt: new Date().toISOString()
  };

  data.submissions.unshift(newSubmission);
  saveData(data);

  res.json({ success: true });
});

// ================= ADMIN API ROUTES =================

function checkAuth(req, res, next) {
  const pw = req.headers['x-admin-password'];
  if (pw !== ADMIN_PASSWORD) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  next();
}

app.post('/api/admin/login', (req, res) => {
  if (req.body.password === ADMIN_PASSWORD) {
    return res.json({ success: true });
  }
  res.status(401).json({ error: 'Wrong password' });
});

app.get('/api/admin/all', checkAuth, (req, res) => {
  res.json(loadData());
});

app.post('/api/admin/new-round', checkAuth, upload.single('midiFile'), (req, res) => {
  const { roundLabel, title, type, description, bpm } = req.body;
  const data = loadData();

  if (data.currentRound) {
    data.pastRounds.unshift({
      ...data.currentRound,
      archivedAt: new Date().toISOString()
    });
  }

  data.currentRound = {
    id: `round-${Date.now()}`,
    roundLabel: roundLabel || 'New Round',
    title: title || 'Untitled Challenge',
    type: type || 'MIDI',
    description: description || '',
    bpm: bpm || 'Any Tempo',
    midiUrl: req.file ? `/uploads/${req.file.filename}` : '',
    midiName: req.file ? req.file.originalname : 'Genre Round (No MIDI)'
  };

  saveData(data);
  res.json({ success: true, currentRound: data.currentRound });
});

app.post('/api/admin/toggle-feature/:id', checkAuth, (req, res) => {
  const data = loadData();
  const sub = data.submissions.find((s) => s.id === req.params.id);
  if (!sub) return res.status(404).json({ error: 'Submission not found' });

  sub.featured = !sub.featured;
  saveData(data);
  res.json({ success: true, submission: sub });
});

app.delete('/api/admin/submission/:id', checkAuth, (req, res) => {
  const data = loadData();
  data.submissions = data.submissions.filter((s) => s.id !== req.params.id);
  saveData(data);
  res.json({ success: true });
});

app.listen(PORT, () => {
  console.log(`MIDI FLIP server running on http://localhost:${PORT}`);
});
