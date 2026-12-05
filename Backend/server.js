const dotenv = require('dotenv');
dotenv.config();

const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const authRoutes = require('./routes/auth');
const userRoutes = require('./routes/users');
const caseRoutes = require('./routes/efiledCases');
const meetingRoutes = require('./routes/meeting');
const analyticsRoutes = require('./routes/analytics');
const chatRoutes = require('./routes/chat');
const metaRoutes = require('./routes/meta');
const lawyerRoutes = require('./routes/lawyers');
const caseRequestRoutes = require('./routes/caseRequests');
const messageRoutes = require('./routes/messages');
const http = require('http');
const { Server: SocketServer } = require('socket.io');
const { registerChat } = require('./sockets/chat');
const swaggerUi = require('swagger-ui-express');
const swaggerJsdoc = require('swagger-jsdoc');

const app = express();

// Enhanced CORS configuration
const corsOptions = {
  // Local dev servers plus the deployed frontend (FRONTEND_URL), for both REST and the chat socket
  origin: ['http://localhost:5173', 'http://localhost:8081', process.env.FRONTEND_URL].filter(Boolean),
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
  credentials: true,
  optionsSuccessStatus: 204
};

app.use(cors(corsOptions));

// Handle preflight requests
app.options('*', cors(corsOptions));

// Additional headers middleware
app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (corsOptions.origin.includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
  }
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  next();
});

app.use(express.json());
app.use(express.urlencoded({ extended: true }));

mongoose.connect(process.env.MONGODB_URI, {
  serverSelectionTimeoutMS: 5000, // Timeout after 5s instead of 30s
})
  .then(() => console.log('Connected to MongoDB'))
  .catch((err) => {
    console.error('MongoDB connection error:', err.message);
    if (err.message.includes('ETIMEDOUT') || err.message.includes('buffering timed out')) {
      console.error('\n' + '='.repeat(50));
      console.error('TROUBLESHOOTING TIP:');
      console.error('If you are using MongoDB Atlas, ensure your CURRENT IP is whitelisted under "Network Access" in the Atlas dashboard.');
      console.error('If you are using local MongoDB, ensure the service is running (mongod).');
      console.error('='.repeat(50) + '\n');
    }
  });

app.use('/api/auth', authRoutes);
app.use('/api/users', userRoutes);
app.use('/api/efiled-cases', caseRoutes);
app.use('/api/meeting', meetingRoutes);
app.use('/api/analytics', analyticsRoutes);
app.use('/api/chat', chatRoutes);
app.use('/api/meta', metaRoutes);
app.use('/api/lawyers', lawyerRoutes);
app.use('/api/case-requests', caseRequestRoutes);
app.use('/api/messages', messageRoutes);

// Swagger API docs at /api-docs
const swaggerSpec = swaggerJsdoc({
  definition: {
    openapi: '3.0.0',
    info: {
      title: 'Legal-Ease API',
      version: '1.0.0',
      description: 'API documentation for the Legal-Ease case management system',
    },
    servers: [{ url: `http://localhost:${process.env.PORT || 5000}` }],
  },
  apis: ['./routes/*.js'],
});
app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(swaggerSpec));

app.use((err, req, res, next) => {
  console.error(err.stack);
  res.status(err.status || 500).json({
    error: {
      message: err.message || 'Internal Server Error',
      status: err.status || 500
    }
  });
});

const PORT = process.env.PORT || 5000;
// One HTTP server for the REST API and the Socket.IO chat (same port, same allowed origins)
const server = http.createServer(app);
const io = new SocketServer(server, {
  cors: { origin: corsOptions.origin, credentials: true }
});
registerChat(io);

server.listen(PORT, () => {
  console.log(`Server is running on port ${PORT}`);
});