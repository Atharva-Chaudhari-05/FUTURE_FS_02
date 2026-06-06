require('dotenv').config();
const mongoose = require('mongoose');

const leadSchema = new mongoose.Schema({
  name: { type: String, required: true },
  email: { type: String, required: true },
  source: { type: String, default: 'Website Contact Form' },
  status: { type: String, enum: ['New', 'Contacted', 'Converted'], default: 'New' },
  notes: { type: String, default: '' },
  createdAt: { type: Date, default: Date.now }
});

const Lead = mongoose.model('Lead', leadSchema);

const demoLeads = [
  { name: 'Sarah Jenkins', email: 'sarah.j@techcorp.com', source: 'LinkedIn Ads', status: 'New', notes: '' },
  { name: 'Michael Chen', email: 'mchen@innovate.io', source: 'Website Contact Form', status: 'Contacted', notes: '[2026-06-03 10:30 AM] Called left voicemail.' },
  { name: 'Elena Rodriguez', email: 'elena.r@globaltrade.net', source: 'Referral', status: 'Converted', notes: '[2026-06-01 14:15 PM] Signed annual contract.' },
  { name: 'David Smith', email: 'dsmith@enterprise.co', source: 'Google Ads', status: 'New', notes: '' },
  { name: 'Priya Patel', email: 'ppatel@startupsolutions.com', source: 'Conference Lead', status: 'Contacted', notes: '[2026-06-02 09:00 AM] Sent follow-up email with pricing deck.' },
  { name: 'James Wilson', email: 'jwilson@retailgroup.com', source: 'Website Contact Form', status: 'New', notes: '' },
  { name: 'Lisa Taylor', email: 'ltaylor@marketingpro.net', source: 'Webinar Registration', status: 'Converted', notes: '[2026-05-28 11:45 AM] Upgraded to premium tier.' }
];

async function seedDatabase() {
  try {
    console.log('Connecting to MongoDB Atlas...');
    await mongoose.connect(process.env.MONGODB_URI);
    
    // Optional: Clear existing leads so we have a clean slate
    await Lead.deleteMany({});
    console.log('Cleared existing data.');
    
    console.log('Inserting demo leads...');
    await Lead.insertMany(demoLeads);
    
    console.log('Successfully inserted demo data!');
    process.exit(0);
  } catch (error) {
    console.error('Error seeding database:', error);
    process.exit(1);
  }
}

seedDatabase();
