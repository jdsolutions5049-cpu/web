const getIntegrationStatus = () => [
  {
    key: 'smtp_mail',
    name: 'SMTP Email Delivery',
    enabled: Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASSWORD),
    envHint: 'SMTP_HOST, SMTP_USER, SMTP_PASSWORD',
  },
  {
    key: 'github',
    name: 'GitHub Repository & PR Sync',
    enabled: Boolean(process.env.GITHUB_TOKEN),
    envHint: 'GITHUB_TOKEN',
  },
  {
    key: 'ai_assistant',
    name: 'AI Learning & Task Assistant',
    enabled: Boolean(process.env.AI_PROVIDER_KEY),
    envHint: 'AI_PROVIDER_KEY',
  },
  {
    key: 'cloud_storage',
    name: 'Cloud Object Storage',
    enabled: Boolean(process.env.CLOUD_STORAGE_BUCKET),
    envHint: 'CLOUD_STORAGE_BUCKET',
  },
  {
    key: 'whatsapp',
    name: 'WhatsApp Notifications',
    enabled: Boolean(process.env.WHATSAPP_API_TOKEN),
    envHint: 'WHATSAPP_API_TOKEN',
  },
];

module.exports = { getIntegrationStatus };
