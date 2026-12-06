const mongoose = require('mongoose');

const careerJobSchema = new mongoose.Schema({
  title: { type: String, required: true, trim: true, maxlength: 100 },
  department: { type: String, trim: true, maxlength: 80 },
  employmentType: { type: String, required: true, trim: true, maxlength: 50 },
  location: { type: String, required: true, trim: true, maxlength: 100 },
  description: { type: String, required: true, trim: true, maxlength: 1200 },
  applyUrl: { type: String, trim: true, maxlength: 300 },
  isActive: { type: Boolean, default: true },
}, { timestamps: true });

const blogPostSchema = new mongoose.Schema({
  slug: { type: String, required: true, trim: true, maxlength: 120 },
  title: { type: String, required: true, trim: true, maxlength: 160 },
  description: { type: String, required: true, trim: true, maxlength: 300 },
  body: { type: String, required: true, trim: true, maxlength: 10000 },
  isActive: { type: Boolean, default: true },
}, { timestamps: true });

const siteSettingSchema = new mongoose.Schema({
  key: { type: String, required: true, unique: true },
  satEnabled: { type: Boolean, default: true },
  satCountdownEnabled: { type: Boolean, default: false },
  satCountdownAt: { type: Date, default: null },
  collegeTrainingEnabled: { type: Boolean, default: true },
  coursesEnabled: { type: Boolean, default: true },
  careerJobs: { type: [careerJobSchema], default: [] },
  blogPosts: { type: [blogPostSchema], default: [] },
  seoKeywords: { type: mongoose.Schema.Types.Mixed, default: () => ({}) },
}, { timestamps: true });

module.exports = mongoose.model('SiteSetting', siteSettingSchema);
