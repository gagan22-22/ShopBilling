require('dotenv').config();
const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');

const app = express();
app.use(cors());
app.use(express.json());

// ---- simple protection: the app must send the secret key ----
app.use((req, res, next) => {
  if (req.path === '/') return next();
  if (req.headers['x-api-key'] !== process.env.API_KEY) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  next();
});

// ---- database model ----
const itemSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    nameLower: { type: String, required: true, unique: true },
    qty: { type: Number, required: true, min: 0 },
    price: { type: Number, default: 0, min: 0 },
  },
  { timestamps: true }
);

itemSchema.set('toJSON', {
  transform: (doc, ret) => {
    ret.id = ret._id.toString();
    delete ret._id;
    delete ret.__v;
    delete ret.nameLower;
    return ret;
  },
});

const Item = mongoose.model('Item', itemSchema);

// ---- routes ----
app.get('/', (req, res) => res.send('Shop API is running'));

// get all items
app.get('/items', async (req, res) => {
  const items = await Item.find().sort({ nameLower: 1 });
  res.json(items);
});

// add item g
app.post('/items', async (req, res) => {
  try {
    const { name, qty, price } = req.body;
    const item = await Item.create({
      name,
      nameLower: String(name).trim().toLowerCase(),
      qty,
      price,
    });
    res.status(201).json(item);
  } catch (e) {
    if (e.code === 11000) return res.status(409).json({ error: 'Item already exists' });
    res.status(400).json({ error: e.message });
  }
});

// update item
app.put('/items/:id', async (req, res) => {
  try {
    const { name, qty, price } = req.body;
    const item = await Item.findByIdAndUpdate(
      req.params.id,
      { name, nameLower: String(name).trim().toLowerCase(), qty, price },
      { new: true, runValidators: true }
    );
    if (!item) return res.status(404).json({ error: 'Not found' });
    res.json(item);
  } catch (e) {
    if (e.code === 11000) return res.status(409).json({ error: 'Item already exists' });
    res.status(400).json({ error: e.message });
  }
});

// delete item
app.delete('/items/:id', async (req, res) => {
  await Item.findByIdAndDelete(req.params.id);
  res.json({ ok: true });
});

// complete a sale: body = { lines: [{ id, qty }] }
app.post('/sale', async (req, res) => {
  const lines = req.body.lines || [];
  const done = [];
  try {
    for (const line of lines) {
      const r = await Item.updateOne(
        { _id: line.id, qty: { $gte: line.qty } },
        { $inc: { qty: -line.qty } }
      );
      if (r.modifiedCount !== 1) {
        throw new Error('Not enough stock for one of the items');
      }
      done.push(line);
    }
    res.json({ ok: true });
  } catch (e) {
    // undo the lines that already succeeded
    for (const line of done) {
      await Item.updateOne({ _id: line.id }, { $inc: { qty: line.qty } });
    }
    res.status(400).json({ error: e.message });
  }
});

// ---- start ----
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