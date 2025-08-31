const TelegramBot = require('node-telegram-bot-api');
const { Client, GatewayIntentBits } = require('discord.js');
require('dotenv').config();

// Конфигурация
const TELEGRAM_TOKEN = process.env.TELEGRAM_BOT_TOKEN;
const DISCORD_TOKEN = process.env.DISCORD_BOT_TOKEN;
const TELEGRAM_CHAT_ID = process.env.TELEGRAM_CHAT_ID; // ID чата в Telegram
const DISCORD_CHANNEL_ID = process.env.DISCORD_CHANNEL_ID; // ID канала в Discord

// Инициализация ботов
const telegramBot = new TelegramBot(TELEGRAM_TOKEN, { polling: true });
const discordClient = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent
  ]
});

// Хранилище для предотвращения бесконечного цикла сообщений
const processedMessages = new Set();
const MESSAGE_LIFETIME = 60000; // 1 минута

// Функция для очистки старых ID сообщений
setInterval(() => {
  processedMessages.clear();
}, MESSAGE_LIFETIME);

// Функция для создания уникального ID сообщения
function createMessageId(platform, messageId, content) {
  return `${platform}_${messageId}_${content.substring(0, 50)}`;
}

// Функции для форматирования сообщений
function formatMessageForTelegram(discordMessage) {
  const author = discordMessage.author.username;
  const content = discordMessage.content;
  
  // Обработка вложений
  let attachments = '';
  if (discordMessage.attachments.size > 0) {
    attachments = '\n📎 Вложения:\n' + 
      Array.from(discordMessage.attachments.values())
        .map(att => `• ${att.name}: ${att.url}`)
        .join('\n');
  }
  
  return `🎮 Discord | ${author}:\n${content}${attachments}`;
}

function formatMessageForDiscord(telegramMessage) {
  const author = telegramMessage.from.first_name + 
    (telegramMessage.from.last_name ? ` ${telegramMessage.from.last_name}` : '') +
    (telegramMessage.from.username ? ` (@${telegramMessage.from.username})` : '');
  
  const content = telegramMessage.text || '[Медиа-контент]';
  
  return `📱 **Telegram** | **${author}**:\n${content}`;
}

// Обработчик сообщений из Discord в Telegram
discordClient.on('messageCreate', async (message) => {
  try {
    // Игнорируем сообщения от ботов и не из нужного канала
    if (message.author.bot || message.channel.id !== DISCORD_CHANNEL_ID) {
      return;
    }
    
    const messageId = createMessageId('discord', message.id, message.content);
    
    // Проверяем, не обработали ли уже это сообщение
    if (processedMessages.has(messageId)) {
      return;
    }
    
    processedMessages.add(messageId);
    
    const formattedMessage = formatMessageForTelegram(message);
    
    // Отправляем в Telegram
    await telegramBot.sendMessage(TELEGRAM_CHAT_ID, formattedMessage);
    
    console.log(`[Discord → Telegram] ${message.author.username}: ${message.content}`);
    
  } catch (error) {
    console.error('Ошибка при пересылке из Discord в Telegram:', error);
  }
});

// Обработчик сообщений из Telegram в Discord
telegramBot.on('message', async (msg) => {
  try {
    // Игнорируем сообщения не из нужного чата или от ботов
    if (msg.chat.id.toString() !== TELEGRAM_CHAT_ID || msg.from.is_bot) {
      return;
    }
    
    const messageId = createMessageId('telegram', msg.message_id, msg.text || '');
    
    // Проверяем, не обработали ли уже это сообщение
    if (processedMessages.has(messageId)) {
      return;
    }
    
    processedMessages.add(messageId);
    
    const discordChannel = await discordClient.channels.fetch(DISCORD_CHANNEL_ID);
    
    // Обработка текстовых сообщений
    if (msg.text) {
      const formattedMessage = formatMessageForDiscord(msg);
      await discordChannel.send(formattedMessage);
    }
    
    // Обработка фото
    if (msg.photo) {
      const photo = msg.photo[msg.photo.length - 1]; // Берем фото наивысшего качества
      const fileLink = await telegramBot.getFileLink(photo.file_id);
      const caption = msg.caption || '';
      
      const messageText = formatMessageForDiscord({
        ...msg,
        text: `[Фото] ${caption}`
      });
      
      await discordChannel.send({
        content: messageText,
        files: [fileLink]
      });
    }
    
    // Обработка документов
    if (msg.document) {
      const fileLink = await telegramBot.getFileLink(msg.document.file_id);
      const messageText = formatMessageForDiscord({
        ...msg,
        text: `[Документ: ${msg.document.file_name}]`
      });
      
      await discordChannel.send({
        content: messageText,
        files: [{
          attachment: fileLink,
          name: msg.document.file_name
        }]
      });
    }
    
    // Обработка стикеров
    if (msg.sticker) {
      const messageText = formatMessageForDiscord({
        ...msg,
        text: `[Стикер: ${msg.sticker.emoji || '😄'}]`
      });
      
      await discordChannel.send(messageText);
    }
    
    console.log(`[Telegram → Discord] ${msg.from.first_name}: ${msg.text || '[Медиа]'}`);
    
  } catch (error) {
    console.error('Ошибка при пересылке из Telegram в Discord:', error);
  }
});

// Запуск Discord бота
discordClient.once('ready', () => {
  console.log(`✅ Discord бот запущен как ${discordClient.user.tag}`);
  console.log(`📢 Мониторинг канала: ${DISCORD_CHANNEL_ID}`);
});

discordClient.on('error', (error) => {
  console.error('Ошибка Discord бота:', error);
});

// Запуск Telegram бота
telegramBot.on('polling_error', (error) => {
  console.error('Ошибка Telegram бота:', error);
});

console.log('🚀 Запуск Telegram-Discord моста...');
console.log(`📱 Telegram: ${TELEGRAM_CHAT_ID}`);
console.log(`🎮 Discord: ${DISCORD_CHANNEL_ID}`);

// Логин в Discord
discordClient.login(DISCORD_TOKEN);

// Обработка завершения работы
process.on('SIGINT', () => {
  console.log('\n🛑 Завершение работы моста...');
  discordClient.destroy();
  telegramBot.stopPolling();
  process.exit(0);
});

process.on('unhandledRejection', (reason, promise) => {
  console.error('Необработанное отклонение промиса:', reason);
});

process.on('uncaughtException', (error) => {
  console.error('Необработанное исключение:', error);
  process.exit(1);
});