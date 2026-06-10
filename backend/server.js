const express = require('express');
const cors = require('cors');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const mongoose = require('mongoose');
require('dotenv').config();

const app = express();
const PORT = process.env.PORT || 5000;
const JWT_SECRET = process.env.JWT_SECRET || 'fallback_secret';
const DATA_FILE = path.join(__dirname, 'data.json');
let useMongo = Boolean(process.env.MONGODB_URI);
let fileDb = { users: [], leads: [] };

const allowedOrigins = [
  'http://localhost:5173',
  process.env.FRONTEND_URL
].filter(Boolean);

app.use(cors({
  origin: function (origin, callback) {
    if (!origin || allowedOrigins.includes(origin)) {
      callback(null, true);
    } else {
      callback(new Error('Not allowed by CORS'));
    }
  }
}));
app.use(express.json());

function loadFileDb() {
  try {
    if (fs.existsSync(DATA_FILE)) {
      const raw = fs.readFileSync(DATA_FILE, 'utf8');
      fileDb = JSON.parse(raw || '{"users":[],"leads":[]}');
    } else {
      fileDb = { users: [], leads: [] };
      saveFileDb();
    }
  } catch (error) {
    console.error('Failed to load local data store:', error);
    fileDb = { users: [], leads: [] };
  }
}

function saveFileDb() {
  try {
    fs.writeFileSync(DATA_FILE, JSON.stringify(fileDb, null, 2));
  } catch (error) {
    console.error('Failed to save local data store:', error);
  }
}

function makeId() {
  return crypto.randomBytes(12).toString('hex');
}

const userSchema = new mongoose.Schema({
  name: { type: String, required: true },
  email: { type: String, required: true, unique: true },
  password: { type: String, required: true },
  role: { type: String, enum: ['admin', 'client'], default: 'client' },
  createdAt: { type: Date, default: Date.now }
});
const User = mongoose.model('User', userSchema);

const leadSchema = new mongoose.Schema({
  name: { type: String, required: true },
  email: { type: String, required: true },
  source: { type: String, default: 'Website Contact Form' },
  status: { type: String, enum: ['New', 'Contacted', 'Converted'], default: 'New' },
  notes: { type: String, default: '' },
  userId: { type: String, default: null },
  createdAt: { type: Date, default: Date.now }
});
const Lead = mongoose.model('Lead', leadSchema);

async function initializeDatabase() {
  if (useMongo) {
    try {
      await mongoose.connect(process.env.MONGODB_URI);
      console.log('🚀 Smoothly connected to Nexus Cloud CRM');
    } catch (err) {
      console.error('MongoDB connection error:', err);
      console.log('Falling back to local JSON store.');
      useMongo = false;
      loadFileDb();
    }
  } else {
    console.log('No MongoDB URI found. Using local JSON store.');
    loadFileDb();
  }
}

function createLocalUser({ name, email, password, role }) {
  const user = {
    _id: makeId(),
    name,
    email,
    password,
    role,
    createdAt: new Date().toISOString()
  };
  fileDb.users.push(user);
  saveFileDb();
  return user;
}

function findLocalUserByEmail(email) {
  return fileDb.users.find((user) => user.email.toLowerCase() === email.toLowerCase());
}

function findLocalUserById(id) {
  return fileDb.users.find((user) => user._id === id);
}

function countLocalUsers() {
  return fileDb.users.length;
}

function createLocalLead({ name, email, source, status, notes, userId }) {
  const lead = {
    _id: makeId(),
    name,
    email,
    source,
    status,
    notes,
    userId,
    createdAt: new Date().toISOString()
  };
  fileDb.leads.push(lead);
  saveFileDb();
  return lead;
}

function findLocalLeadByEmail(email) {
  return fileDb.leads.find((lead) => lead.email.toLowerCase() === email.toLowerCase());
}

function findLocalLeadById(id) {
  return fileDb.leads.find((lead) => lead._id === id);
}

function findLocalLeads() {
  return [...fileDb.leads].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
}

function deleteLocalLeadById(id) {
  const index = fileDb.leads.findIndex((lead) => lead._id === id);
  if (index >= 0) {
    const [removed] = fileDb.leads.splice(index, 1);
    saveFileDb();
    return removed;
  }
  return null;
}

const authenticateToken = (req, res, next) => {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];
  if (!token) return res.status(401).json({ message: 'Access denied. No token provided.' });

  jwt.verify(token, JWT_SECRET, (err, user) => {
    if (err) return res.status(403).json({ message: 'Invalid token.' });
    req.user = user;
    next();
  });
};

const isAdmin = (req, res, next) => {
  if (req.user && req.user.role === 'admin') {
    next();
  } else {
    res.status(403).json({ message: 'Access denied. Admin only.' });
  }
};

app.post('/api/auth/register', async (req, res) => {
  try {
    const { name, email, password } = req.body;
    if (!name || !email || !password) return res.status(400).json({ message: 'All fields are required.' });

    if (useMongo) {
      const existingUser = await User.findOne({ email });
      if (existingUser) return res.status(400).json({ message: 'Email already exists.' });

      const salt = await bcrypt.genSalt(10);
      const hashedPassword = await bcrypt.hash(password, salt);
      const userCount = await User.countDocuments();
      const role = userCount === 0 ? 'admin' : 'client';
      const newUser = new User({ name, email, password: hashedPassword, role });
      await newUser.save();

      if (role === 'client') {
        let lead = await Lead.findOne({ email });
        if (!lead) {
          lead = new Lead({ name, email, source: 'Self Registered', status: 'New', userId: newUser._id });
        } else {
          lead.userId = newUser._id;
        }
        await lead.save();
      }
      return res.status(201).json({ message: 'Registration successful' });
    }

    const existingUser = findLocalUserByEmail(email);
    if (existingUser) return res.status(400).json({ message: 'Email already exists.' });

    const salt = await bcrypt.genSalt(10);
    const hashedPassword = await bcrypt.hash(password, salt);
    const role = countLocalUsers() === 0 ? 'admin' : 'client';
    const newUser = createLocalUser({ name, email, password: hashedPassword, role });

    if (role === 'client') {
      let lead = findLocalLeadByEmail(email);
      if (!lead) {
        createLocalLead({ name, email, source: 'Self Registered', status: 'New', notes: '', userId: newUser._id });
      }
    }

    return res.status(201).json({ message: 'Registration successful' });
  } catch (error) {
    console.error('Register error:', error);
    res.status(500).json({ message: 'Server Error' });
  }
});

app.post('/api/auth/login', async (req, res) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) return res.status(400).json({ message: 'Email and password required.' });

    if (useMongo) {
      const user = await User.findOne({ email });
      if (!user) return res.status(400).json({ message: 'Invalid credentials.' });
      const isMatch = await bcrypt.compare(password, user.password);
      if (!isMatch) return res.status(400).json({ message: 'Invalid credentials.' });
      const token = jwt.sign({ id: user._id, role: user.role }, JWT_SECRET, { expiresIn: '1d' });
      return res.json({ token, user: { id: user._id, name: user.name, email: user.email, role: user.role } });
    }

    const user = findLocalUserByEmail(email);
    if (!user) return res.status(400).json({ message: 'Invalid credentials.' });
    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) return res.status(400).json({ message: 'Invalid credentials.' });
    const token = jwt.sign({ id: user._id, role: user.role }, JWT_SECRET, { expiresIn: '1d' });
    return res.json({ token, user: { id: user._id, name: user.name, email: user.email, role: user.role } });
  } catch (error) {
    console.error('Login error:', error);
    res.status(500).json({ message: 'Server Error' });
  }
});

app.get('/api/auth/me', authenticateToken, async (req, res) => {
  try {
    if (useMongo) {
      const user = await User.findById(req.user.id).select('-password');
      if (!user) return res.status(404).json({ message: 'User not found' });
      return res.json(user);
    }

    const user = findLocalUserById(req.user.id);
    if (!user) return res.status(404).json({ message: 'User not found' });
    const { password, ...safeUser } = user;
    return res.json(safeUser);
  } catch (error) {
    res.status(500).json({ message: 'Server Error' });
  }
});

app.get('/api/leads/me', authenticateToken, async (req, res) => {
  try {
    if (useMongo) {
      const user = await User.findById(req.user.id);
      const lead = await Lead.findOne({ email: user.email });
      if (!lead) return res.status(404).json({ message: 'Lead profile not found' });
      return res.json(lead);
    }

    const user = findLocalUserById(req.user.id);
    const lead = findLocalLeadByEmail(user.email);
    if (!lead) return res.status(404).json({ message: 'Lead profile not found' });
    return res.json(lead);
  } catch (error) {
    res.status(500).json({ message: 'Server Error' });
  }
});

app.get('/api/leads', authenticateToken, isAdmin, async (req, res) => {
  try {
    if (useMongo) {
      const leads = await Lead.find().sort({ createdAt: -1 });
      return res.json(leads);
    }
    return res.json(findLocalLeads());
  } catch (error) {
    res.status(500).json({ message: 'Server Error' });
  }
});

app.post('/api/leads', authenticateToken, isAdmin, async (req, res) => {
  try {
    const { name, email, source, status, notes } = req.body;
    if (!name || !email) return res.status(400).json({ message: 'Name and email are required' });

    if (useMongo) {
      const newLead = new Lead({ name, email, source: source || 'Website Contact Form', status: status || 'New', notes: notes || '' });
      const savedLead = await newLead.save();
      return res.status(201).json(savedLead);
    }

    const savedLead = createLocalLead({
      name,
      email,
      source: source || 'Website Contact Form',
      status: status || 'New',
      notes: notes || '',
      userId: null
    });
    return res.status(201).json(savedLead);
  } catch (error) {
    res.status(500).json({ message: 'Server Error' });
  }
});

app.put('/api/leads/:id', authenticateToken, isAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const { status, notes } = req.body;

    if (useMongo) {
      const lead = await Lead.findById(id);
      if (!lead) return res.status(404).json({ message: 'Lead not found' });
      if (status) lead.status = status;
      if (notes) {
        const timestamp = new Date().toLocaleString();
        const newNoteEntry = `[${timestamp}] ${notes}`;
        lead.notes = lead.notes ? `${lead.notes}\n${newNoteEntry}` : newNoteEntry;
      }
      const updatedLead = await lead.save();
      return res.json(updatedLead);
    }

    const lead = findLocalLeadById(id);
    if (!lead) return res.status(404).json({ message: 'Lead not found' });
    if (status) lead.status = status;
    if (notes) {
      const timestamp = new Date().toLocaleString();
      const newNoteEntry = `[${timestamp}] ${notes}`;
      lead.notes = lead.notes ? `${lead.notes}\n${newNoteEntry}` : newNoteEntry;
    }
    saveFileDb();
    return res.json(lead);
  } catch (error) {
    res.status(500).json({ message: 'Server Error' });
  }
});

app.delete('/api/leads/:id', authenticateToken, isAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    if (useMongo) {
      const lead = await Lead.findByIdAndDelete(id);
      if (!lead) return res.status(404).json({ message: 'Lead not found' });
      return res.json({ message: 'Lead successfully deleted' });
    }

    const lead = deleteLocalLeadById(id);
    if (!lead) return res.status(404).json({ message: 'Lead not found' });
    return res.json({ message: 'Lead successfully deleted' });
  } catch (error) {
    res.status(500).json({ message: 'Server Error' });
  }
});

initializeDatabase().then(() => {
  app.listen(PORT, () => {
    console.log(`Server is running on port ${PORT}`);
  });
});
