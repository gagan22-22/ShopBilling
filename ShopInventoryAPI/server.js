require('dotenv').config();
const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');

const app = express();
app.use(cors());
app.use(express.json());

const JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET) {
  console.error('JWT_SECRET is missing');
  process.exit(1);
}

// ---------- models ----------
const User = mongoose.model(
  'User',
  new mongoose.Schema(
    {
      name: { type: String, required: true, trim: true },
      shopName: { type: String, default: 'My Shop', trim: true },
      email: { type: String, required: true, unique: true, lowercase: true, trim: true },
      passwordHash: { type: String, required: true },
    },
    { timestamps: true }
  )
);

const productSchema = new mongoose.Schema(
  {
    owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    name: { type: String, required: true, trim: true },
    nameLower: { type: String, required: true },
    qty: { type: Number, required: true, min: 0 },
    price: { type: Number, default: 0, min: 0 },
  },
  { timestamps: true }
);
productSchema.index({ owner: 1, nameLower: 1 }, { unique: true });
productSchema.set('toJSON', {
  transform: (doc, ret) => {
    ret.id = ret._id.toString();
    delete ret._id; delete ret.__v; delete ret.nameLower; delete ret.owner;
    return ret;
  },
});
const Product = mongoose.model('Product', productSchema);

const saleSchema = new mongoose.Schema(
  {
    owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    lines: [{ item: mongoose.Schema.Types.ObjectId, name: String, price: Number, qty: Number }],
    total: Number,
    payment: { type: String, default: 'Cash' },
    customer: { type: String, default: '' },
  },
  { timestamps: true }
);
saleSchema.set('toJSON', {
  transform: (doc, ret) => {
    ret.id = ret._id.toString();
    delete ret._id; delete ret.__v; delete ret.owner;
    return ret;
  },
});
const Sale = mongoose.model('Sale', saleSchema);

// ---------- helpers ----------
const wrap = (fn) => (req, res) =>
  Promise.resolve(fn(req, res)).catch((e) => res.status(500).json({ error: e.message }));

const sign = (user) => jwt.sign({ uid: user._id.toString() }, JWT_SECRET, { expiresIn: '30d' });
const publicUser = (u) => ({ id: u._id.toString(), name: u.name, shopName: u.shopName, email: u.email });

const auth = (req, res, next) => {
  const h = req.headers.authorization || '';
  const token = h.startsWith('Bearer ') ? h.slice(7) : '';
  try {
    req.userId = jwt.verify(token, JWT_SECRET).uid;
    next();
  } catch (e) {
    res.status(401).json({ error: 'Please sign in again' });
  }
};

// ---------- auth routes ----------
app.get('/', (req, res) => res.send('Shop API is running'));

app.post('/auth/signup', wrap(async (req, res) => {
  const { name, shopName, email, password } = req.body;
  if (!name || !email || !password) return res.status(400).json({ error: 'Name, email and password are required' });
  if (String(password).length < 6) return res.status(400).json({ error: 'Password must be at least 6 characters' });
  const exists = await User.findOne({ email: String(email).toLowerCase().trim() });
  if (exists) return res.status(409).json({ error: 'This email is already registered' });
  const user = await User.create({
    name,
    shopName: shopName || 'My Shop',
    email,
    passwordHash: await bcrypt.hash(String(password), 10),
  });
  res.status(201).json({ token: sign(user), user: publicUser(user) });
}));

app.post('/auth/login', wrap(async (req, res) => {
  const { email, password } = req.body;
  const user = await User.findOne({ email: String(email || '').toLowerCase().trim() });
  if (!user || !(await bcrypt.compare(String(password || ''), user.passwordHash))) {
    return res.status(401).json({ error: 'Wrong email or password' });
  }
  res.json({ token: sign(user), user: publicUser(user) });
}));

app.get('/auth/me', auth, wrap(async (req, res) => {
  const user = await User.findById(req.userId);
  if (!user) return res.status(401).json({ error: 'Please sign in again' });
  res.json({ user: publicUser(user) });
}));

app.put('/auth/shop', auth, wrap(async (req, res) => {
  const user = await User.findByIdAndUpdate(
    req.userId,
    { shopName: String(req.body.shopName || 'My Shop').trim() },
    { new: true }
  );
  res.json({ user: publicUser(user) });
}));

// ---------- items ----------
app.get('/items', auth, wrap(async (req, res) => {
  res.json(await Product.find({ owner: req.userId }).sort({ nameLower: 1 }));
}));

app.post('/items', auth, wrap(async (req, res) => {
  try {
    const { name, qty, price } = req.body;
    const item = await Product.create({
      owner: req.userId, name, nameLower: String(name).trim().toLowerCase(), qty, price,
    });
    res.status(201).json(item);
  } catch (e) {
    if (e.code === 11000) return res.status(409).json({ error: 'Item already exists' });
    res.status(400).json({ error: e.message });
  }
}));

app.put('/items/:id', auth, wrap(async (req, res) => {
  try {
    const { name, qty, price } = req.body;
    const item = await Product.findOneAndUpdate(
      { _id: req.params.id, owner: req.userId },
      { name, nameLower: String(name).trim().toLowerCase(), qty, price },
      { new: true, runValidators: true }
    );
    if (!item) return res.status(404).json({ error: 'Not found' });
    res.json(item);
  } catch (e) {
    if (e.code === 11000) return res.status(409).json({ error: 'Item already exists' });
    res.status(400).json({ error: e.message });
  }
}));

app.delete('/items/:id', auth, wrap(async (req, res) => {
  await Product.findOneAndDelete({ _id: req.params.id, owner: req.userId });
  res.json({ ok: true });
}));

// ---------- sale ----------
app.post('/sale', auth, wrap(async (req, res) => {
  const lines = req.body.lines || [];
  if (!lines.length) return res.status(400).json({ error: 'Bill is empty' });
  const done = [];
  const saved = [];
  let total = 0;
  try {
    for (const l of lines) {
      const q = parseInt(l.qty, 10);
      if (!(q > 0)) throw new Error('Invalid quantity');
      const it = await Product.findOneAndUpdate(
        { _id: l.id, owner: req.userId, qty: { $gte: q } },
        { $inc: { qty: -q } },
        { new: true }
      );
      if (!it) throw new Error('Not enough stock for one of the items');
      done.push({ id: it._id, qty: q });
      saved.push({ item: it._id, name: it.name, price: it.price, qty: q });
      total += it.price * q;
    }
    const sale = await Sale.create({
      owner: req.userId,
      lines: saved,
      total,
      payment: req.body.payment || 'Cash',
      customer: (req.body.customer || '').trim(),
    });
    res.json(sale);
  } catch (e) {
    for (const d of done) {
      await Product.updateOne({ _id: d.id, owner: req.userId }, { $inc: { qty: d.qty } });
    }
    res.status(400).json({ error: e.message });
  }
}));

// ---------- sales report: /sales?from=ISO&to=ISO ----------
app.get('/sales', auth, wrap(async (req, res) => {
  const from = new Date(req.query.from || 0);
  const to = new Date(req.query.to || Date.now());
  const sales = await Sale.find({
    owner: req.userId,
    createdAt: { $gte: from, $lte: to },
  }).sort({ createdAt: -1 }).limit(2000);

  let revenue = 0, itemsSold = 0;
  const top = {};
  const byPayment = {};
  for (const s of sales) {
    revenue += s.total;
    byPayment[s.payment] = (byPayment[s.payment] || 0) + s.total;
    for (const l of s.lines) {
      itemsSold += l.qty;
      top[l.name] = top[l.name] || { name: l.name, qty: 0, amount: 0 };
      top[l.name].qty += l.qty;
      top[l.name].amount += l.qty * l.price;
    }
  }
  res.json({
    summary: { revenue, bills: sales.length, itemsSold, byPayment },
    top: Object.values(top).sort((a, b) => b.qty - a.qty).slice(0, 5),
    sales,
  });
}));

// ---------- start ----------
mongoose
  .connect(process.env.MONGODB_URI)
  .then(() => {
    const port = process.env.PORT || 3000;
    app.listen(port, () => console.log('Server running on port ' + port));
  })
  .catch((err) => {
    console.error('MongoDB connection failed:', err.message);
    process.exit(1);
  });