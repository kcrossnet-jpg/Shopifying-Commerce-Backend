const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { z } = require('zod');
const { query } = require('../config/db');
const { validate } = require('../middleware/validate');
const { HttpError } = require('../utils/httpError');

const router = express.Router();

const credentials = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
  password: z.string().min(8).max(128),
});

const registerBody = credentials.extend({
  name: z.string().trim().min(1).max(100),
  phone: z.string().trim().max(20).optional(),
});

function signToken(payload, expiresIn) {
  return jwt.sign(payload, process.env.JWT_SECRET, { expiresIn });
}

// Admin / staff login
router.post('/admin/login', validate(credentials), async (req, res) => {
  const { email, password } = req.validated.body;
  const {
    rows: [user],
  } = await query('SELECT id, password_hash, role FROM admin_users WHERE email = $1', [email]);

  if (!user || !(await bcrypt.compare(password, user.password_hash))) {
    throw new HttpError(401, 'Invalid email or password');
  }

  const token = signToken({ sub: String(user.id), type: 'admin', role: user.role }, '12h');
  res.json({ token });
});

// Customer registration
router.post('/customers/register', validate(registerBody), async (req, res) => {
  const { email, password, name, phone } = req.validated.body;
  const passwordHash = await bcrypt.hash(password, 12);

  const {
    rows: [customer],
  } = await query(
    `INSERT INTO customers (email, password_hash, name, phone)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (email) DO NOTHING
     RETURNING id, email, name, phone`,
    [email, passwordHash, name, phone ?? null]
  );
  if (!customer) {
    throw new HttpError(409, 'An account with this email already exists');
  }

  const token = signToken({ sub: String(customer.id), type: 'customer' }, '30d');
  res.status(201).json({ token, customer });
});

// Customer login
router.post('/customers/login', validate(credentials), async (req, res) => {
  const { email, password } = req.validated.body;
  const {
    rows: [customer],
  } = await query(
    'SELECT id, email, name, phone, password_hash FROM customers WHERE email = $1',
    [email]
  );

  if (!customer || !(await bcrypt.compare(password, customer.password_hash))) {
    throw new HttpError(401, 'Invalid email or password');
  }

  const token = signToken({ sub: String(customer.id), type: 'customer' }, '30d');
  const { password_hash, ...safeCustomer } = customer;
  res.json({ token, customer: safeCustomer });
});

module.exports = router;
