import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { getSupportChannelId, slugifySchoolChannelId } from '../utils/realtimeChat';

describe('Real-Time Support Chat (Server-Authoritative + Socket.IO)', () => {
  test('generates deterministic, isolated support and school channel IDs', () => {
    assert.equal(getSupportChannelId('usr_12345'), 'support-usr_12345');
    assert.equal(
      slugifySchoolChannelId('Complexo Escolar N.º 789 - Maria Raimundo dos Santos'),
      'school-complexo-escolar-n-789-maria-raimundo-dos-santos'
    );
    assert.notEqual(
      slugifySchoolChannelId('Escola A'),
      slugifySchoolChannelId('Escola B')
    );
  });

  test('SupportChatModal avoids duplicate sends and removes rigid reply lock', () => {
    const modalSrc = fs.readFileSync(
      path.resolve('src/components/chat/SupportChatModal.tsx'),
      'utf8'
    );
    // Must NEVER call realtimeChat.sendMessage directly (App.tsx is single send authority)
    assert.doesNotMatch(modalSrc, /realtimeChat\.sendMessage\(/);
    // Must NEVER lock the user after sending one message
    assert.doesNotMatch(modalSrc, /isWaitingForReply/);
    // Must expose admin support filters & ticket resolution toggle
    assert.match(modalSrc, /onToggleChannelStatus/);
    assert.match(modalSrc, /Resolvidas/);
    assert.match(modalSrc, /isRealtimeConnected/);
  });

  test('App.tsx hydrates chat from server and sends messages via a single authoritative path', () => {
    const appSrc = fs.readFileSync(path.resolve('src/App.tsx'), 'utf8');
    assert.match(appSrc, /realtimeChat\.connectUser\(/);
    assert.match(appSrc, /realtimeChat\.fetchChatState\(/);
    assert.match(appSrc, /realtimeChat\.sendMessage\(newMsg,\s*channelMeta\)/);
    assert.match(appSrc, /onMarkChannelRead=\{handleMarkChatChannelRead\}/);
    assert.match(appSrc, /onToggleChannelStatus=\{handleToggleChatChannelStatus\}/);
  });

  test('Server signaling and Express API support Socket.IO rooms, deduplication, and ticket endpoints', () => {
    const signalingSrc = fs.readFileSync(path.resolve('server/signaling.ts'), 'utf8');
    assert.match(signalingSrc, /socket\.on\(\s*'chat:subscribe'/);
    assert.match(signalingSrc, /socket\.on\(\s*'chat:join-channel'/);
    assert.match(signalingSrc, /socket\.on\(\s*'chat:typing'/);

    const serverSrc = fs.readFileSync(path.resolve('server.ts'), 'utf8');
    assert.match(serverSrc, /app\.get\("\/api\/chat\/state"/);
    assert.match(serverSrc, /app\.post\("\/api\/chat\/channels"/);
    assert.match(serverSrc, /app\.post\("\/api\/chat\/messages"/);
    assert.match(serverSrc, /app\.post\("\/api\/chat\/channels\/:channelId\/read"/);
    assert.match(serverSrc, /app\.post\("\/api\/chat\/channels\/:channelId\/status"/);
    assert.match(serverSrc, /deduplicateChatMessages/);
    assert.match(serverSrc, /emitChatChannelToAuthorized/);
  });
});
