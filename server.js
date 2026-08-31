const express = require('express');
const { Pool } = require('pg');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 8000;
const JWT_SECRET = process.env.JWT_SECRET || 'georealestate_secure_jwt_secret_key_2026';
const DATABASE_URL = process.env.DATABASE_URL || 'postgres://postgres:postgrespassword@localhost:5432/georealestate';

// PostgreSQL Connection Pool
const pool = new Pool({
  connectionString: DATABASE_URL,
});

// Middleware
app.use(express.json({ limit: '100mb' })); // Support large photos & video base64 uploads
app.use(express.static(path.join(__dirname)));

// Initialize PostgreSQL Tables & Pre-seed Users
async function initDatabase() {
  let retries = 5;
  while (retries) {
    try {
      console.log('Connecting to PostgreSQL database...');
      
      // Users Table
      await pool.query(`
        CREATE TABLE IF NOT EXISTS users (
          id SERIAL PRIMARY KEY,
          username VARCHAR(50) UNIQUE NOT NULL,
          password_hash VARCHAR(255) NOT NULL,
          role VARCHAR(20) NOT NULL DEFAULT 'user',
          created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
        );
      `);

      // Properties Table with photo, video, visibility, and referral support
      await pool.query(`
        CREATE TABLE IF NOT EXISTS properties (
          id VARCHAR(100) PRIMARY KEY,
          title VARCHAR(255) NOT NULL,
          price NUMERIC NOT NULL,
          status VARCHAR(50) NOT NULL,
          type VARCHAR(50) NOT NULL,
          bedrooms INT DEFAULT 0,
          bathrooms INT DEFAULT 0,
          kitchens INT DEFAULT 0,
          area_sqft INT DEFAULT 0,
          visibility VARCHAR(20) DEFAULT 'public',
          referred_by VARCHAR(100) DEFAULT 'Direct / None',
          description TEXT,
          image TEXT,
          video TEXT,
          lat DOUBLE PRECISION,
          lng DOUBLE PRECISION,
          address TEXT,
          created_by VARCHAR(50),
          created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
        );
      `);

      // Add columns safely if upgrading existing table
      await pool.query(`
        ALTER TABLE properties ADD COLUMN IF NOT EXISTS kitchens INT DEFAULT 0;
        ALTER TABLE properties ADD COLUMN IF NOT EXISTS visibility VARCHAR(20) DEFAULT 'public';
        ALTER TABLE properties ADD COLUMN IF NOT EXISTS referred_by VARCHAR(100) DEFAULT 'Direct / None';
      `);

      // Seed Default Accounts if empty
      const userRes = await pool.query('SELECT COUNT(*) FROM users');
      if (parseInt(userRes.rows[0].count, 10) === 0) {
        const adminHash = await bcrypt.hash('admin123', 10);
        const userHash = await bcrypt.hash('user123', 10);

        await pool.query(
          `INSERT INTO users (username, password_hash, role) VALUES ($1, $2, $3), ($4, $5, $6)`,
          ['admin', adminHash, 'admin', 'user', userHash, 'user']
        );
        console.log('Pre-seeded default database accounts: admin/admin123 & user/user123');
      }

      console.log('PostgreSQL Database initialization complete.');
      break;
    } catch (err) {
      console.error('PostgreSQL connection retry error:', err.message);
      retries -= 1;
      await new Promise(res => setTimeout(res, 3000));
    }
  }
}

// Optional Auth Token middleware (does not reject guests)
function optionalAuthenticateToken(req, res, next) {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];
  if (!token) {
    req.user = null;
    return next();
  }
  jwt.verify(token, JWT_SECRET, (err, user) => {
    req.user = err ? null : user;
    next();
  });
}

// Authentication Middleware
function authenticateToken(req, res, next) {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];

  if (!token) return res.status(401).json({ error: 'Authentication token required' });

  jwt.verify(token, JWT_SECRET, (err, user) => {
    if (err) return res.status(403).json({ error: 'Invalid or expired token' });
    req.user = user;
    next();
  });
}

// --- Auth Routes ---

// POST /api/auth/login - User/Admin Login
app.post('/api/auth/login', async (req, res) => {
  const { username, password } = req.body;
  if (!username || !password) {
    return res.status(400).json({ error: 'Username and password required' });
  }

  try {
    const result = await pool.query('SELECT * FROM users WHERE username = $1', [username.toLowerCase().trim()]);
    const user = result.rows[0];

    if (!user) {
      return res.status(401).json({ error: 'Invalid username or password' });
    }

    const match = await bcrypt.compare(password, user.password_hash);
    if (!match) {
      return res.status(401).json({ error: 'Invalid username or password' });
    }

    const token = jwt.sign(
      { id: user.id, username: user.username, role: user.role },
      JWT_SECRET,
      { expiresIn: '7d' }
    );

    res.json({
      token,
      user: {
        id: user.id,
        username: user.username,
        role: user.role
      }
    });
  } catch (err) {
    console.error('Login error:', err);
    res.status(500).json({ error: 'Internal server login error' });
  }
});

// POST /api/auth/register - Register New User Account
app.post('/api/auth/register', async (req, res) => {
  const { username, password, role } = req.body;
  if (!username || !password) {
    return res.status(400).json({ error: 'Username and password required' });
  }

  try {
    const userRole = role === 'admin' ? 'admin' : 'user';
    const hash = await bcrypt.hash(password, 10);

    const result = await pool.query(
      'INSERT INTO users (username, password_hash, role) VALUES ($1, $2, $3) RETURNING id, username, role',
      [username.toLowerCase().trim(), hash, userRole]
    );

    const newUser = result.rows[0];
    const token = jwt.sign(
      { id: newUser.id, username: newUser.username, role: newUser.role },
      JWT_SECRET,
      { expiresIn: '7d' }
    );

    res.json({ token, user: newUser });
  } catch (err) {
    if (err.code === '23505') { // Unique constraint violation
      return res.status(400).json({ error: 'Username already exists' });
    }
    console.error('Registration error:', err);
    res.status(500).json({ error: 'Internal server registration error' });
  }
});

// --- Property Routes ---

// GET /api/properties - Fetch all properties (Filters private listings by user / admin)
app.get('/api/properties', optionalAuthenticateToken, async (req, res) => {
  try {
    const currentUser = req.user ? req.user.username : null;
    const currentRole = req.user ? req.user.role : null;

    let query = `
      SELECT 
        id, title, price, status, type, bedrooms, bathrooms, kitchens,
        area_sqft AS "areaSqFt", visibility, referred_by AS "referredBy", 
        description, image, video, lat, lng, address, 
        created_by AS "createdBy", created_at AS "createdAt", updated_at AS "updatedAt"
      FROM properties 
    `;

    // Privacy logic: Public OR owned by user OR requested by admin
    if (currentRole === 'admin') {
      query += ` ORDER BY created_at DESC`;
    } else if (currentUser) {
      query += ` WHERE visibility = 'public' OR created_by = '${currentUser}' ORDER BY created_at DESC`;
    } else {
      query += ` WHERE visibility = 'public' ORDER BY created_at DESC`;
    }

    const result = await pool.query(query);
    res.json(result.rows);
  } catch (err) {
    console.error('Fetch properties error:', err);
    res.status(500).json({ error: err.message });
  }
});

// GET /api/properties/:id - Fetch property by ID
app.get('/api/properties/:id', optionalAuthenticateToken, async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT 
        id, title, price, status, type, bedrooms, bathrooms, kitchens,
        area_sqft AS "areaSqFt", visibility, referred_by AS "referredBy", 
        description, image, video, lat, lng, address, 
        created_by AS "createdBy", created_at AS "createdAt", updated_at AS "updatedAt"
      FROM properties WHERE id = $1
    `, [req.params.id]);

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Property not found' });
    }

    const prop = result.rows[0];
    const currentUser = req.user ? req.user.username : null;
    const currentRole = req.user ? req.user.role : null;

    if (prop.visibility === 'private' && currentRole !== 'admin' && prop.createdBy !== currentUser) {
      return res.status(403).json({ error: 'Access Denied: Private Property' });
    }

    res.json(prop);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/properties - Create or update property (Any authenticated user can log)
app.post('/api/properties', authenticateToken, async (req, res) => {
  const p = req.body;
  const id = p.id || 'prop_' + Date.now() + '_' + Math.random().toString(36).substr(2, 5);
  const createdBy = req.user.username;

  const query = `
    INSERT INTO properties (
      id, title, price, status, type, bedrooms, bathrooms, kitchens, area_sqft, 
      visibility, referred_by, description, image, video, lat, lng, address, created_by, updated_at
    ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, CURRENT_TIMESTAMP)
    ON CONFLICT (id) DO UPDATE SET
      title = EXCLUDED.title,
      price = EXCLUDED.price,
      status = EXCLUDED.status,
      type = EXCLUDED.type,
      bedrooms = EXCLUDED.bedrooms,
      bathrooms = EXCLUDED.bathrooms,
      kitchens = EXCLUDED.kitchens,
      area_sqft = EXCLUDED.area_sqft,
      visibility = EXCLUDED.visibility,
      referred_by = EXCLUDED.referred_by,
      description = EXCLUDED.description,
      image = EXCLUDED.image,
      video = EXCLUDED.video,
      lat = EXCLUDED.lat,
      lng = EXCLUDED.lng,
      address = EXCLUDED.address,
      updated_at = CURRENT_TIMESTAMP
    RETURNING *;
  `;

  const values = [
    id, p.title, p.price, p.status, p.type,
    p.bedrooms || 0, p.bathrooms || 0, p.kitchens || 0, p.areaSqFt || 0,
    p.visibility || 'public', p.referredBy || 'Direct / None',
    p.description || '', p.image || '', p.video || '',
    p.lat || 0, p.lng || 0, p.address || '', createdBy
  ];

  try {
    const result = await pool.query(query, values);
    const savedProp = result.rows[0];

    // Background sync to Google Sheets Webhook
    const googleSheetsWebhookUrl = process.env.GOOGLE_SHEETS_WEBHOOK_URL;
    if (googleSheetsWebhookUrl) {
      console.log('Sending webhook to Google Sheets:', googleSheetsWebhookUrl);
      fetch(googleSheetsWebhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        redirect: 'follow',
        body: JSON.stringify({
          id: savedProp.id,
          title: savedProp.title,
          price: savedProp.price,
          status: savedProp.status,
          type: savedProp.type,
          bedrooms: savedProp.bedrooms,
          bathrooms: savedProp.bathrooms,
          kitchens: savedProp.kitchens,
          areaSqFt: savedProp.area_sqft,
          visibility: savedProp.visibility,
          referredBy: savedProp.referred_by,
          address: savedProp.address,
          lat: savedProp.lat,
          lng: savedProp.lng,
          createdBy: savedProp.created_by,
          timestamp: new Date().toISOString()
        })
      })
      .then(async (res) => {
        const text = await res.text();
        console.log('Google Sheets Webhook Response:', res.status, text.substring(0, 200));
      })
      .catch(e => console.error('Google Sheets Webhook sync error:', e));
    }

    res.json(savedProp);
  } catch (err) {
    console.error('Save property error:', err);
    res.status(500).json({ error: err.message });
  }
});

// DELETE /api/properties/:id - Delete property (Admin can delete all, Broker can delete own)
app.delete('/api/properties/:id', authenticateToken, async (req, res) => {
  try {
    const checkRes = await pool.query('SELECT created_by FROM properties WHERE id = $1', [req.params.id]);
    if (checkRes.rows.length === 0) {
      return res.status(404).json({ error: 'Property not found' });
    }

    const createdBy = checkRes.rows[0].created_by;
    const isOwner = createdBy === req.user.username;
    const isAdmin = req.user.role === 'admin';
    const isBroker = req.user.role === 'broker';

    if (!isAdmin && !(isBroker && isOwner)) {
      return res.status(403).json({ error: 'Permission Denied: Brokers can only delete their own listings.' });
    }

    await pool.query('DELETE FROM properties WHERE id = $1', [req.params.id]);
    res.json({ message: 'Deleted successfully', id: req.params.id });
  } catch (err) {
    console.error('Delete property error:', err);
    res.status(500).json({ error: err.message });
  }
});

// POST /api/sync/push - Push offline created/updated properties batch
app.post('/api/sync/push', optionalAuthenticateToken, async (req, res) => {
  const { changes } = req.body; // Array of property objects
  if (!Array.isArray(changes) || changes.length === 0) {
    return res.json({ synced: [], errors: [] });
  }

  const synced = [];
  const errors = [];

  for (const item of changes) {
    try {
      const propId = item.id || `prop_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`;
      const creator = item.createdBy || (req.user ? req.user.username : 'Offline / Guest');
      
      const query = `
        INSERT INTO properties (
          id, title, price, status, type, bedrooms, bathrooms, kitchens, area_sqft,
          visibility, referred_by, description, image, video, lat, lng, address, created_by, updated_at
        ) VALUES (
          $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, CURRENT_TIMESTAMP
        )
        ON CONFLICT (id) DO UPDATE SET
          title = EXCLUDED.title,
          price = EXCLUDED.price,
          status = EXCLUDED.status,
          type = EXCLUDED.type,
          bedrooms = EXCLUDED.bedrooms,
          bathrooms = EXCLUDED.bathrooms,
          kitchens = EXCLUDED.kitchens,
          area_sqft = EXCLUDED.area_sqft,
          visibility = EXCLUDED.visibility,
          referred_by = EXCLUDED.referred_by,
          description = EXCLUDED.description,
          image = EXCLUDED.image,
          video = EXCLUDED.video,
          lat = EXCLUDED.lat,
          lng = EXCLUDED.lng,
          address = EXCLUDED.address,
          updated_at = CURRENT_TIMESTAMP
        RETURNING *;
      `;

      const values = [
        propId,
        item.title || 'Untitled Sync Property',
        parseFloat(item.price) || 0,
        item.status || 'For Sale',
        item.type || 'Plot',
        parseInt(item.bedrooms, 10) || 0,
        parseInt(item.bathrooms, 10) || 0,
        parseInt(item.kitchens, 10) || 0,
        parseInt(item.areaSqFt || item.area_sqft, 10) || 0,
        item.visibility || 'public',
        item.referredBy || item.referred_by || 'Direct / None',
        item.description || '',
        item.image || '',
        item.video || '',
        item.lat ? parseFloat(item.lat) : 0,
        item.lng ? parseFloat(item.lng) : 0,
        item.address || '',
        creator
      ];

      const result = await pool.query(query, values);
      synced.push(result.rows[0]);
    } catch (err) {
      console.error('Error syncing item:', item.id, err.message);
      errors.push({ id: item.id, error: err.message });
    }
  }

  res.json({ synced, errors });
});

// GET /api/sync/pull - Pull server changes updated since timestamp
app.get('/api/sync/pull', optionalAuthenticateToken, async (req, res) => {
  const since = req.query.since ? new Date(req.query.since) : new Date(0);
  try {
    const result = await pool.query(
      'SELECT * FROM properties WHERE updated_at > $1 ORDER BY updated_at ASC',
      [since]
    );
    res.json({ properties: result.rows, serverTime: new Date().toISOString() });
  } catch (err) {
    console.error('Sync pull error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// Fallback SPA routing
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

// Start Server and Initialize DB
app.listen(PORT, '0.0.0.0', async () => {
  console.log(`GeoRealEstate server running on http://0.0.0.0:${PORT}`);
  await initDatabase();
});
