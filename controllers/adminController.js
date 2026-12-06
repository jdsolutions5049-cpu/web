const Contact = require('../models/Contact');
const Enquiry = require('../models/Enquiry');
const SiteSetting = require('../models/SiteSetting');
const pageController = require('./pageController');
const mongoose = require('mongoose');
const crypto = require('crypto');
const { sameToken } = require('../middleware/security');
const blogStore = require('./blogStore');

exports.requireLogin = (req, res, next) => {
  if (!req.session.admin) return res.render('admin-login', { title: 'Admin Login', error: null });
  if (!req.session.csrfToken) req.session.csrfToken = crypto.randomBytes(32).toString('hex');
  res.locals.csrfToken = req.session.csrfToken;
  next();
};

exports.login = (req, res, next) => {
  const valid = sameToken(req.body.username, process.env.ADMIN_USERNAME) && sameToken(req.body.password, process.env.ADMIN_PASSWORD);
  if (!valid) return res.status(401).render('admin-login', { title: 'Admin Login', error: 'Invalid credentials.' });
  req.session.regenerate(error => {
    if (error) return next(error);
    req.session.admin = true;
    req.session.csrfToken = crypto.randomBytes(32).toString('hex');
    req.session.save(saveError => saveError ? next(saveError) : res.redirect('/admin'));
  });
};

exports.logout = (req, res, next) => req.session.destroy(error => {
  if (error) return next(error);
  res.clearCookie(process.env.NODE_ENV === 'production' ? '__Host-jds.sid' : 'jds.sid', {
    httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/',
  });
  res.redirect('/admin');
});

exports.data = async (req, res, next) => {
  const fallbackSettings = { satEnabled: true, satCountdownEnabled: false, satCountdownAt: null, collegeTrainingEnabled: true, coursesEnabled: true, careerJobs: [] };
  if (SiteSetting.db.readyState !== 1) {
    req.adminData = { enquiries: [], contacts: [] };
    req.siteSettings = { ...fallbackSettings, blogPosts: await blogStore.read() };
    req.adminDatabaseAvailable = false;
    return next();
  }
  try {
    const [enquiries, contacts, siteSettings] = await Promise.all([
      Enquiry.find().sort({ createdAt: -1 }).lean(),
      Contact.find().sort({ createdAt: -1 }).lean(),
      SiteSetting.findOne({ key: 'main' }).lean(),
    ]);
    req.adminData = { enquiries, contacts };
    req.siteSettings = { ...(siteSettings || fallbackSettings), blogPosts: await blogStore.read() };
    req.adminDatabaseAvailable = true;
    next();
  } catch (error) {
    console.warn('Admin dashboard data could not be loaded:', error.message);
    req.adminData = { enquiries: [], contacts: [] };
    req.siteSettings = { ...fallbackSettings, blogPosts: await blogStore.read() };
    req.adminDatabaseAvailable = false;
    next();
  }
};

exports.updateSatVisibility = async (req, res, next) => {
  try {
    const returnView = req.body.returnView || (req.headers.referer && req.headers.referer.includes('view=') ? new URL(req.headers.referer, 'http://localhost').searchParams.get('view') : null);
    const redirectUrl = returnView ? `/admin?view=${encodeURIComponent(returnView)}` : '/admin?view=sat';
    if (SiteSetting.db.readyState !== 1) return res.redirect(`${redirectUrl}${redirectUrl.includes('?') ? '&' : '?'}error=Database+unavailable.+The+SAT+page+setting+was+not+saved.`);
    await SiteSetting.findOneAndUpdate(
      { key: 'main' },
      { $set: { satEnabled: req.body.satEnabled === 'on' } },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );
    res.redirect(redirectUrl);
  } catch (error) { next(error); }
};

exports.updateSatTimer = async (req, res, next) => {
  try {
    if (SiteSetting.db.readyState !== 1) return res.redirect('/admin?view=sat&error=Database+unavailable.+The+countdown+setting+was+not+saved.');
    const enabled = req.body.satCountdownEnabled === 'on';
    const dateInput = String(req.body.satCountdownAt || '').trim();
    let countdownAt;
    if (enabled) {
      if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(dateInput)) {
        return res.redirect('/admin?view=sat&error=Choose+a+valid+countdown+date+and+time.');
      }
      countdownAt = new Date(`${dateInput}:00+05:30`);
      if (Number.isNaN(countdownAt.getTime()) || countdownAt <= new Date()) {
        return res.redirect('/admin?view=sat&error=Countdown+date+must+be+in+the+future.');
      }
    }
    const update = { satCountdownEnabled: enabled };
    if (countdownAt) update.satCountdownAt = countdownAt;
    await SiteSetting.findOneAndUpdate(
      { key: 'main' },
      { $set: update },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );
    res.redirect('/admin?view=sat');
  } catch (error) { next(error); }
};

exports.updateCollegeTrainingVisibility = async (req, res, next) => {
  try {
    const returnView = req.body.returnView || (req.headers.referer && req.headers.referer.includes('view=') ? new URL(req.headers.referer, 'http://localhost').searchParams.get('view') : null);
    const redirectUrl = returnView ? `/admin?view=${encodeURIComponent(returnView)}` : '/admin?view=college';
    if (SiteSetting.db.readyState !== 1) return res.redirect(`${redirectUrl}${redirectUrl.includes('?') ? '&' : '?'}error=Database+unavailable.+The+College+Workshops+page+setting+was+not+saved.`);
    await SiteSetting.findOneAndUpdate(
      { key: 'main' },
      { $set: { collegeTrainingEnabled: req.body.collegeTrainingEnabled === 'on' } },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );
    res.redirect(redirectUrl);
  } catch (error) { next(error); }
};

exports.updateCoursesVisibility = async (req, res, next) => {
  try {
    const returnView = req.body.returnView || (req.headers.referer && req.headers.referer.includes('view=') ? new URL(req.headers.referer, 'http://localhost').searchParams.get('view') : null);
    const redirectUrl = returnView ? `/admin?view=${encodeURIComponent(returnView)}` : '/admin?view=courses';
    if (SiteSetting.db.readyState !== 1) return res.redirect(`${redirectUrl}${redirectUrl.includes('?') ? '&' : '?'}error=Database+unavailable.+The+Courses+page+setting+was+not+saved.`);
    await SiteSetting.findOneAndUpdate(
      { key: 'main' },
      { $set: { coursesEnabled: req.body.coursesEnabled === 'on' } },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );
    res.redirect(redirectUrl);
  } catch (error) { next(error); }
};

exports.createCareerJob = async (req, res, next) => {
  try {
    if (SiteSetting.db.readyState !== 1) return res.redirect('/admin?view=recruitment&error=Database+unavailable.+The+career+opening+was+not+saved.');
    const job = {
      title: String(req.body.title || '').trim(),
      department: String(req.body.department || '').trim(),
      employmentType: String(req.body.employmentType || '').trim(),
      location: String(req.body.location || '').trim(),
      description: String(req.body.description || '').trim(),
      applyUrl: String(req.body.applyUrl || '').trim(),
      isActive: req.body.isActive === 'on',
    };
    if (!job.title || !job.employmentType || !job.location || !job.description) {
      return res.redirect('/admin?view=recruitment&error=Complete+the+required+job+details.');
    }
    if (job.applyUrl && !/^(https:\/\/|mailto:)[^\s]+$/i.test(job.applyUrl)) {
      return res.redirect('/admin?view=recruitment&error=Application+link+must+start+with+https%3A%2F%2F+or+mailto%3A.');
    }
    const settings = await SiteSetting.findOneAndUpdate(
      { key: 'main' }, { $setOnInsert: { key: 'main' } },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );
    if (!settings.careerJobs) settings.careerJobs = [];
    settings.careerJobs.push(job);
    await settings.save();
    res.redirect('/admin?view=recruitment');
  } catch (error) { next(error); }
};

exports.createBlogPost = async (req, res, next) => {
  try {
    const title = String(req.body.title || '').trim();
    const description = String(req.body.description || '').trim();
    const body = String(req.body.body || '').trim();
    const slug = title.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 120);
    if (!title || !description || !body || !slug || title.length > 160 || description.length > 300 || body.length > 10000) {
      return res.redirect('/admin?view=blog&error=Complete+the+required+blog+fields+within+the+length+limits.');
    }
    const posts = await blogStore.read();
    if (posts.some(post => post.slug === slug)) {
      return res.redirect('/admin?view=blog&error=A+blog+post+with+that+title+already+exists.');
    }
    posts.unshift({ id: crypto.randomUUID(), slug, title, description, body, isActive: true, createdAt: new Date().toISOString() });
    await blogStore.write(posts);
    res.redirect('/admin?view=blog&message=Blog+post+published.');
  } catch (error) { next(error); }
};

exports.deleteBlogPost = async (req, res, next) => {
  try {
    const posts = await blogStore.read();
    await blogStore.write(posts.filter(post => post.id !== req.params.postId && String(post._id || '') !== req.params.postId));
    res.redirect('/admin?view=blog');
  } catch (error) { next(error); }
};

exports.deleteCareerJob = async (req, res, next) => {
  try {
    if (SiteSetting.db.readyState !== 1) return res.redirect('/admin?view=recruitment&error=Database+unavailable.+The+career+opening+was+not+removed.');
    const settings = await SiteSetting.findOne({ key: 'main' });
    const job = settings?.careerJobs?.id(req.params.jobId);
    if (job) {
      job.deleteOne();
      await settings.save();
    }
    res.redirect('/admin?view=recruitment');
  } catch (error) { next(error); }
};

exports.delete = async (req, res, next) => {
  try {
    if (Enquiry.db.readyState !== 1) return res.redirect('/admin?error=Database+unavailable.+The+entry+was+not+removed.');
    if (!['contacts', 'enquiries'].includes(req.params.collection) || !mongoose.isValidObjectId(req.params.id)) {
      return res.redirect('/admin?error=Invalid+record+identifier.');
    }
    const Model = req.params.collection === 'contacts' ? Contact : Enquiry;
    await Model.findByIdAndDelete(req.params.id);
    res.redirect('/admin');
  } catch (error) { next(error); }
};

exports.updateSeoKeywords = async (req, res, next) => {
  try {
    const page = pageController.seoPageOptions.find(option => option.key === String(req.body.page || ''));
    if (!page) return res.redirect('/admin?view=seo&error=Choose+a+valid+page.');
    if (SiteSetting.db.readyState !== 1) {
      return res.redirect(`/admin?view=seo&seoPage=${encodeURIComponent(page.key)}&error=SEO+keywords+could+not+be+saved+right+now.`);
    }
    const submitted = typeof req.body.keywords === 'string' ? req.body.keywords : '';
    const keywords = [...new Set(submitted.split(/[\n,]/).map(value => value.trim().slice(0, 80)).filter(Boolean))].slice(0, 20);
    await SiteSetting.findOneAndUpdate(
      { key: 'main' },
      { $setOnInsert: { key: 'main' }, $set: { [`seoKeywords.${page.key}`]: keywords } },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );
    res.redirect(`/admin?view=seo&seoPage=${encodeURIComponent(page.key)}&message=SEO+keywords+saved.`);
  } catch (error) { next(error); }
};
