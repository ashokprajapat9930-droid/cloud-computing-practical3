require('dotenv').config();
const express = require('express');
const multer = require('multer');
const {
  S3Client,
  PutObjectCommand,
  ListObjectsV2Command,
  GetObjectCommand,
} = require('@aws-sdk/client-s3');
const { getSignedUrl } = require('@aws-sdk/s3-request-presigner');

const app = express();
const upload = multer({ storage: multer.memoryStorage() });

const s3 = new S3Client({
  region: process.env.AWS_REGION,
  credentials: {
    accessKeyId: process.env.AWS_ACCESS_KEY_ID,
    secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY,
  },
});

const BUCKET = process.env.S3_BUCKET_NAME;

app.use(express.json());
app.use(express.static('public'));

const cleanFolder = (name) =>
  name.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '');

// Create a user folder (prefix ending with '/')
app.post('/api/folders', async (req, res) => {
  try {
    const folder = cleanFolder(req.body.username || '');
    if (!folder) {
      return res.status(400).json({ error: 'Please enter a valid username.' });
    }

    await s3.send(
      new PutObjectCommand({
        Bucket: BUCKET,
        Key: `${folder}/`,
        Body: '',
      })
    );

    res.json({ message: `Folder "${folder}/" created.` });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Upload a file into the user's folder
app.post('/api/upload', upload.single('file'), async (req, res) => {
  try {
    const folder = cleanFolder(req.body.username || '');
    if (!folder || !req.file) {
      return res.status(400).json({ error: 'Username and a file are required.' });
    }

    const key = `${folder}/${Date.now()}-${req.file.originalname}`;

    await s3.send(
      new PutObjectCommand({
        Bucket: BUCKET,
        Key: key,
        Body: req.file.buffer,
        ContentType: req.file.mimetype,
      })
    );

    res.json({ message: `Uploaded to ${key}`, key });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// List files inside a user's folder
app.get('/api/files/:username', async (req, res) => {
  try {
    const folder = cleanFolder(req.params.username);
    if (!folder) return res.json({ files: [] });

    const data = await s3.send(
      new ListObjectsV2Command({
        Bucket: BUCKET,
        Prefix: `${folder}/`,
      })
    );

    const files = (data.Contents || [])
      .map((item) => item.Key)
      .filter((key) => key !== `${folder}/`);

    res.json({ files });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Generate a temporary presigned URL to view/download a file
app.get('/api/presign', async (req, res) => {
  try {
    const folder = cleanFolder(req.query.username || '');
    const key = req.query.key || '';

    if (!folder || !key.startsWith(`${folder}/`) || key.endsWith('/')) {
      return res.status(400).json({ error: 'Invalid user or file key.' });
    }

    const expiresIn = 300; // 5 minutes
    const command = new GetObjectCommand({
      Bucket: BUCKET,
      Key: key,
    });

    const url = await getSignedUrl(s3, command, { expiresIn });
    res.json({ url, expiresIn });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

const port = process.env.PORT || 3000;
app.listen(port, () => {
  console.log(`Server running at http://localhost:${port}`);
});
