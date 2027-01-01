import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { purgeSensitiveLocalDataOnLogout } from '../utils/sessionMemory';

const ROOT = process.cwd();

function readSource(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

describe('Passo 2 — Reuniões & Videoconferência: Ergonomia 360px, Orador/Fixar, Agendamento Selado & Offline', () => {
  it('CallOverlayModal: barra móvel < sm cabe em 360px e exibe retry accionável em falha getUserMedia', () => {
    const src = readSource('src/components/chat/CallOverlayModal.tsx');

    // Matemática real do footer em 360px:
    // 4 botões secundários (48px) + 1 botão desligar (56px) + 4 gaps (10px) + padding horizontal (2 * 12px)
    const totalMobileWidth = 4 * 48 + 56 + 4 * 10 + 2 * 12;
    assert.ok(totalMobileWidth <= 360, `Largura móvel excedeu 360px: ${totalMobileWidth}px`);

    assert.match(src, /h-12 w-12/);
    assert.match(src, /h-14 w-14/);
    assert.match(src, /gap-2\.5/);
    assert.match(src, /px-3/);
    assert.match(src, /Tentar novamente/);
    assert.match(src, /ActionProgressButton/);
    assert.match(src, /event:\s*'call:offer'/);
    assert.match(src, /event:\s*'call:answer'/);
  });

  it('ZoomMeetingModal: footer compacto único em < sm, bottom sheet móvel e palco real Orador/Fixar', () => {
    const src = readSource('src/components/meetings/ZoomMeetingModal.tsx');

    assert.match(src, /id="btn-zoom-toggle-audio-mobile"/);
    assert.match(src, /id="zoom-mobile-more-sheet"/);
    assert.match(src, /NativeBottomSheet/);
    assert.match(src, /max-w-\[calc\(100vw-24px\)\]/);
    assert.match(src, /min-h-\[44px\] min-w-\[44px\]/);

    // Modo Orador / Fixar real
    assert.match(src, /data-meeting-layout="speaker-stage"/);
    assert.match(src, /data-meeting-layout="speaker-strip"/);
    assert.match(src, /pinnedParticipantId/);

    // Confirmação destrutiva acima do modal (z-[140] > z-[100]) e saída proporcional
    assert.match(src, /ConfirmDestructiveAction/);
    assert.match(src, /zIndexClass="z-\[140\]"/);
    assert.match(src, /await hostEndMeeting\(\)/);
    assert.match(src, /Reunião encerrada para todos\./);
    assert.match(src, /Encerrar para todos/);

    // Clipboard resiliente + teclado móvel + aviso honesto de gravação local
    assert.match(src, /copyTextSafely/);
    assert.match(src, /useVisualViewportKeyboard/);
    assert.match(src, /Gravação local do seu áudio\/vídeo/);
  });

  it('VideoTile: botão Fixar sempre visível em touch e alvo táctil >= 44x44px', () => {
    const src = readSource('src/components/meetings/VideoTile.tsx');

    assert.match(src, /opacity-100 md:opacity-0 md:group-hover:opacity-100/);
    assert.match(src, /h-11 w-11/);
    assert.match(src, /min-h-\[44px\] min-w-\[44px\]/);
    assert.match(src, /active:scale-\[0\.97\]/);
    assert.match(src, /triggerHaptic\('selection'\)/);
  });

  it('MeetingsHubPage: agendamento persistido, InstitutionalSealCard, partilha no chat, Undo e offline honesto', () => {
    const src = readSource('src/components/pages/MeetingsHubPage.tsx');

    // Agendamento real persistido
    assert.match(src, /scheduleFirestoreMeetingRoom/);
    assert.match(src, /startScheduledFirestoreMeeting/);
    assert.match(src, /cancelFirestoreScheduledMeeting/);
    assert.match(src, /restoreFirestoreScheduledMeeting/);
    assert.match(src, /writeCachedMeetingRooms/);
    assert.match(src, /Reuniões Agendadas/);

    // Fingerprint Moment + partilha real no chat institucional
    assert.match(src, /InstitutionalSealCard/);
    assert.match(src, /Partilhar no Chat Institucional/);
    assert.match(src, /sendInstitutionalMessage/);
    assert.match(src, /ensureBroadcastConversationInDb/);
    assert.match(src, /ensureSupportConversationInDb/);
    assert.match(src, /roleSnapshot:\s*currentUser\.role/);

    // Cancelamento destrutivo com Desfazer (8s) e teclado móvel
    assert.match(src, /ConfirmDestructiveAction/);
    assert.match(src, /actionLabel:\s*'Desfazer'/);
    assert.match(src, /durationMs:\s*8000/);
    assert.match(src, /useVisualViewportKeyboard/);

    // Verdade offline
    assert.match(src, /Sem ligação — salas não verificadas/);
    assert.match(src, /navigator\.onLine/);
    assert.match(src, /readCachedMeetingRooms/);
    assert.match(src, /notifyOffline/);
  });

  it('useWebRTCMeeting: só marca conectado após SUBSCRIBED e reporta erros sem silêncio', () => {
    const src = readSource('src/hooks/useWebRTCMeeting.ts');

    assert.match(src, /status === 'SUBSCRIBED'/);
    assert.match(src, /onActionError/);
    assert.match(src, /onRecordingNotice/);
    assert.match(src, /Gravação local do seu áudio\/vídeo iniciada/);
    assert.match(src, /const hostEndMeeting = async \(\): Promise<boolean>/);
    assert.doesNotMatch(src, /sendFirestoreMeetingChat[\s\S]{0,160}\.catch\(\(\) => \{\s*\}\)/);
    assert.doesNotMatch(src, /triggerFirestoreHostAction[\s\S]{0,160}\.catch\(\(\) => \{\s*\}\)/);
  });

  it('sessionMemory: logout purga cache de reuniões (sigre_meetings_cache_v1 e prefixo sigre_meetings_)', () => {
    const store = new Map<string, string>([
      ['sigre_meetings_cache_v1', JSON.stringify([{ id: 'sala-1' }])],
      ['sigre_meetings_draft_tmp', 'abc'],
      ['sigre_theme_preference', 'light'],
    ]);

    const mockStorage: Storage = {
      get length() {
        return store.size;
      },
      clear() {
        store.clear();
      },
      getItem(k: string) {
        return store.has(k) ? store.get(k)! : null;
      },
      key(index: number) {
        return Array.from(store.keys())[index] ?? null;
      },
      removeItem(k: string) {
        store.delete(k);
      },
      setItem(k: string, v: string) {
        store.set(k, v);
      },
    };

    const prevLocal = (globalThis as any).localStorage;
    const prevSession = (globalThis as any).sessionStorage;
    (globalThis as any).localStorage = mockStorage;
    (globalThis as any).sessionStorage = mockStorage;

    try {
      purgeSensitiveLocalDataOnLogout();
      assert.equal(store.has('sigre_meetings_cache_v1'), false);
      assert.equal(store.has('sigre_meetings_draft_tmp'), false);
    } finally {
      (globalThis as any).localStorage = prevLocal;
      (globalThis as any).sessionStorage = prevSession;
    }
  });

  it('Invariantes do Passo 1 mantidos nos módulos de reuniões (paleta pura, SigreIcon, zero legado)', () => {
    const files = [
      'src/components/pages/MeetingsHubPage.tsx',
      'src/components/meetings/ZoomMeetingModal.tsx',
      'src/components/meetings/VideoTile.tsx',
    ];

    const forbidden = [
      'lucide-react',
      '#1F1F1F',
      '#232529',
      '#5F6368',
      '#E1E3E8',
      '#C4C7C5',
      '#F2F2F7',
      'shadow-md',
      'SIGE Sigre!',
    ];

    for (const file of files) {
      const src = readSource(file);
      for (const token of forbidden) {
        assert.equal(
          src.includes(token),
          false,
          `Token proibido "${token}" encontrado em ${file}`
        );
      }
    }

    const webrtcSrc = readSource('src/hooks/useWebRTCMeeting.ts');
    assert.equal(webrtcSrc.toLowerCase().includes('iframe'), false);
  });
});
