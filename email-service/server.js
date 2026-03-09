require('dotenv').config();
const express = require('express');
const cors = require('cors');
const { auth, requiredScopes } = require('express-oauth2-jwt-bearer');

const app = express();
const PORT = process.env.PORT || 3002;

app.use(cors());
app.use(express.json());

const checkJwt = auth({
    issuerBaseURL: `https://${process.env.AUTH0_DOMAIN}`,
    audience: process.env.AUTH0_AUDIENCE,
});

app.get('/health', (req, res) => {
    res.json({ status: 'ok', service: 'email-service' });
});

// Simulated email sending endpoint
// Here you should implement your actual email sending logic
app.post('/send', checkJwt, requiredScopes('send:email'), (req, res) => {
    const email = req.auth.payload['https://my-email-ticket.api/email'] || req.auth.payload.email;
    const { to, subject, template, org_id } = req.body;

    console.log('────────────────────────────────────────');
    console.log('EMAIL SEND REQUEST RECEIVED');
    console.log('────────────────────────────────────────');
    console.log('  From org:  ', email || 'unknown');
    console.log('  To:        ', to);
    console.log('  Subject:   ', subject || '(using template)');
    console.log('  Template:  ', template || '(none)');
    console.log('  Token sub: ', req.auth.payload.sub);
    console.log('  Token aud: ', req.auth.payload.aud);
    console.log('────────────────────────────────────────');

    res.json({
        success: true,
        message: 'Email sent successfully (simulated)',
        details: {
            to,
            subject: subject || `Template: ${template}`,
            org_id,
            processed_at: new Date().toISOString(),
        },
    });
});

app.listen(PORT, () => {
    console.log(`Email Service running on http://localhost:${PORT}`);
    console.log(`  Auth0 domain:   ${process.env.AUTH0_DOMAIN}`);
    console.log(`  Audience:       ${process.env.AUTH0_AUDIENCE}`);
    console.log(`  Endpoints:`);
    console.log(`    GET  /health  — health check`);
    console.log(`    POST /send    — send email (requires token with send:email scope)`);
});
