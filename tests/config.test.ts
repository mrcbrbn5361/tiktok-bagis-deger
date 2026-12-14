import { describe, expect, it } from 'vitest';

import { loadConfig } from '../apps/server/src/config.js';

describe('sunucu yapılandırması', () => {
  it('resume ayarını doğru okur', () => {
    expect(loadConfig({ TIKTOK_RECONNECT_RESUME: 'false' }).tiktokReconnectResume).toBe(false);
    expect(loadConfig({ TIKTOK_RECONNECT_RESUME: '0' }).tiktokReconnectResume).toBe(false);
    expect(loadConfig({ TIKTOK_RECONNECT_RESUME: 'true' }).tiktokReconnectResume).toBe(true);
    expect(loadConfig({}).tiktokReconnectResume).toBeUndefined();
  });

  it('geçersiz resume değerini açık bir hatayla reddeder', () => {
    expect(() => loadConfig({ TIKTOK_RECONNECT_RESUME: 'belki' })).toThrow(
      /TIKTOK_RECONNECT_RESUME/,
    );
  });

  it('API anahtarı olmadan da yapılandırma yüklenir', () => {
    expect(loadConfig({}).eulerApiKey).toBeUndefined();
  });

  it('TikTok sağlayıcısını seçer (varsayılan tiklive)', () => {
    expect(loadConfig({}).tiktokProvider).toBe('tiklive');
    expect(loadConfig({ TIKTOK_PROVIDER: 'tokio-connector' }).tiktokProvider).toBe(
      'tokio-connector',
    );
    expect(() => loadConfig({ TIKTOK_PROVIDER: 'bilinmeyen' })).toThrow(/TIKTOK_PROVIDER/);
  });

  it('ttwid çerezini kırpar, boşsa tanımsız bırakır', () => {
    expect(loadConfig({ TIKTOK_TTWID: '  abc  ' }).tiktokTtwid).toBe('abc');
    expect(loadConfig({ TIKTOK_TTWID: '   ' }).tiktokTtwid).toBeUndefined();
  });
});
