// Telegram бот для тестового LENIVINS.AI, Задача 2.
// Любой email, отправленный боту, записывается на лист «Задача 2».
// Проект Apps Script (script.new или Расширения → Apps Script таблицы),
// впишите токен от @BotFather в TOKEN и один раз запустите setup().

const TOKEN = 'ВСТАВЬТЕ_ТОКЕН_ОТ_BOTFATHER';
const SHEET_ID = '1UWxvdl0fDVxBuagYxVPG264Ew62xyi4-3T_GoOMEBGM';
const SHEET_NAME = 'Задача 2';
const API = 'https://api.telegram.org/bot' + TOKEN + '/';

function setup() {
  // убираем вебхук, если был, и запускаем проверку сообщений каждую минуту
  UrlFetchApp.fetch(API + 'deleteWebhook');
  ScriptApp.getProjectTriggers().forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('poll').timeBased().everyMinutes(1).create();
  poll();
}

function poll() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) return;
  try {
    const props = PropertiesService.getScriptProperties();
    const offset = Number(props.getProperty('offset') || 0);
    const res = JSON.parse(UrlFetchApp.fetch(API + 'getUpdates?timeout=0&offset=' + offset).getContentText());
    if (!res.ok) return;
    res.result.forEach(u => {
      props.setProperty('offset', String(u.update_id + 1));
      const m = u.message;
      if (!m || !m.text) return;
      handle(m);
    });
  } finally {
    lock.releaseLock();
  }
}

function handle(m) {
  const chatId = m.chat.id;
  const text = m.text.trim();
  if (text === '/start') {
    send(chatId, 'Привет! Отправьте мне email, и я запишу его в таблицу.');
    return;
  }
  const found = text.match(/[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}/g);
  if (!found) {
    send(chatId, 'Не вижу email в сообщении. Пример: name@example.com');
    return;
  }
  const sheet = SpreadsheetApp.openById(SHEET_ID).getSheetByName(SHEET_NAME);
  const user = m.from.username ? '@' + m.from.username : (m.from.first_name || '');
  found.forEach(email => sheet.appendRow([new Date(), email.toLowerCase(), user]));
  send(chatId, 'Готово, записал в таблицу: ' + found.join(', '));
}

function send(chatId, text) {
  UrlFetchApp.fetch(API + 'sendMessage', {
    method: 'post',
    contentType: 'application/json',
    payload: JSON.stringify({ chat_id: chatId, text: text })
  });
}
