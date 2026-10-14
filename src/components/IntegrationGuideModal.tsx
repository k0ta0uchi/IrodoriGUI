import React, { useState } from 'react';
import {
  Copy,
  Check,
  ExternalLink,
  Film,
  MessageSquare,
  AlertTriangle,
  Radio,
  X,
  Sparkles,
} from 'lucide-react';
import { getBackendUrl } from '../utils/backendUrl';

interface IntegrationGuideModalProps {
  isOpen: boolean;
  onClose: () => void;
  isRunning?: boolean;
}

export const IntegrationGuideModal: React.FC<IntegrationGuideModalProps> = ({
  isOpen,
  onClose,
  isRunning = true,
}) => {
  const [activeTab, setActiveTab] = useState<'ymm4' | 'onecome' | 'api'>('ymm4');
  const [copied, setCopied] = useState<boolean>(false);

  if (!isOpen) return null;

  const apiUrl = getBackendUrl();

  const handleCopyUrl = async () => {
    try {
      await navigator.clipboard.writeText(apiUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (e) {
      console.error('Failed to copy API URL:', e);
    }
  };

  return (
    <div
      style={{
        position: 'fixed',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        background: 'rgba(8, 9, 10, 0.85)',
        backdropFilter: 'blur(10px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 99999,
        padding: '20px',
      }}
    >
      <div
        className="glass-panel"
        style={{
          width: '100%',
          maxWidth: '680px',
          background: 'var(--color-obsidian)',
          border: '1px solid var(--color-graphite)',
          borderRadius: 'var(--radius-cards)',
          boxShadow: '0 24px 60px rgba(0, 0, 0, 0.7)',
          overflow: 'hidden',
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        {/* ヘッダー */}
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            padding: '16px 20px',
            borderBottom: '1px solid var(--color-graphite)',
            background: 'var(--color-carbon)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Radio size={16} style={{ color: isRunning ? 'var(--color-pulse-green)' : 'var(--color-coral-red)' }} />
            <span style={{ fontSize: '14px', fontWeight: 600, color: 'var(--color-paper)' }}>
              VOICEVOX 外部連携クイックガイド
            </span>
          </div>

          <button
            type="button"
            onClick={onClose}
            style={{
              color: 'var(--color-fog)',
              padding: '4px',
              borderRadius: 'var(--radius-buttons)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
            title="閉じる"
          >
            <X size={18} />
          </button>
        </div>

        {/* 接続情報カード (URLワンクリックコピー) */}
        <div
          style={{
            padding: '16px 20px',
            background: 'linear-gradient(135deg, rgba(39, 166, 68, 0.06) 0%, rgba(22, 23, 24, 0.9) 100%)',
            borderBottom: '1px solid var(--color-graphite)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '12px',
          }}
        >
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <span className={`status-dot ${isRunning ? 'online' : ''}`} />
              <span style={{ fontSize: '11px', color: isRunning ? 'var(--color-pulse-green)' : 'var(--color-fog)' }}>
                {isRunning ? 'エンジン稼働中 (VOICEVOX 0.14.0 互換モード)' : 'エンジン停止中'}
              </span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '4px' }}>
              <span style={{ fontSize: '12px', color: 'var(--color-fog)' }}>連携用 API URL:</span>
              <code
                style={{
                  fontFamily: 'var(--font-mono)',
                  fontSize: '13px',
                  fontWeight: 600,
                  color: 'var(--color-paper)',
                  background: 'var(--color-carbon)',
                  padding: '3px 8px',
                  borderRadius: 'var(--radius-badges)',
                  border: '1px solid var(--color-graphite)',
                }}
              >
                {apiUrl}
              </code>
            </div>
          </div>

          <button
            type="button"
            className={copied ? 'btn-primary' : 'btn-secondary'}
            onClick={handleCopyUrl}
            style={{ fontSize: '12px', padding: '6px 14px' }}
          >
            {copied ? (
              <>
                <Check size={14} style={{ color: 'var(--color-void)' }} />
                <span>コピーしました！</span>
              </>
            ) : (
              <>
                <Copy size={14} />
                <span>URL をコピー</span>
              </>
            )}
          </button>
        </div>

        {/* タブナビゲーション */}
        <div
          style={{
            display: 'flex',
            gap: '2px',
            padding: '10px 20px 0',
            background: 'var(--color-carbon)',
            borderBottom: '1px solid var(--color-graphite)',
          }}
        >
          <button
            type="button"
            onClick={() => setActiveTab('ymm4')}
            style={{
              padding: '8px 14px',
              fontSize: '12px',
              fontWeight: 510,
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              borderBottom: activeTab === 'ymm4' ? '2px solid var(--color-acid-lime)' : '2px solid transparent',
              color: activeTab === 'ymm4' ? 'var(--color-paper)' : 'var(--color-fog)',
              transition: 'color var(--transition-fast)',
            }}
          >
            <Film size={14} />
            <span>ゆっくりMovieMaker4 (YMM4)</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('onecome')}
            style={{
              padding: '8px 14px',
              fontSize: '12px',
              fontWeight: 510,
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              borderBottom: activeTab === 'onecome' ? '2px solid var(--color-acid-lime)' : '2px solid transparent',
              color: activeTab === 'onecome' ? 'var(--color-paper)' : 'var(--color-fog)',
              transition: 'color var(--transition-fast)',
            }}
          >
            <MessageSquare size={14} />
            <span>わんコメ (OneCome)</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('api')}
            style={{
              padding: '8px 14px',
              fontSize: '12px',
              fontWeight: 510,
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              borderBottom: activeTab === 'api' ? '2px solid var(--color-acid-lime)' : '2px solid transparent',
              color: activeTab === 'api' ? 'var(--color-paper)' : 'var(--color-fog)',
              transition: 'color var(--transition-fast)',
            }}
          >
            <ExternalLink size={14} />
            <span>REST API / トラブルシューティング</span>
          </button>
        </div>

        {/* タブコンテンツ */}
        <div style={{ padding: '20px', maxHeight: '420px', overflowY: 'auto' }}>
          {/* YMM4 */}
          {activeTab === 'ymm4' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div style={{ fontSize: '13px', color: 'var(--color-paper)', fontWeight: 590 }}>
                🎬 ゆっくりMovieMaker4 (YMM4) での接続手順
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                <div
                  style={{
                    background: 'var(--color-carbon)',
                    border: '1px solid var(--color-graphite)',
                    borderRadius: 'var(--radius-inputs)',
                    padding: '12px',
                  }}
                >
                  <div style={{ fontSize: '12px', fontWeight: 600, color: 'var(--color-acid-lime)', marginBottom: '4px' }}>
                    1. YMM4 のボイス設定を開く
                  </div>
                  <div style={{ fontSize: '11.5px', color: 'var(--color-mist)', lineHeight: 1.6 }}>
                    YMM4 のメニューバーから <strong>[ファイル] → [設定] → [ボイス]</strong> を開きます。
                  </div>
                </div>

                <div
                  style={{
                    background: 'var(--color-carbon)',
                    border: '1px solid var(--color-graphite)',
                    borderRadius: 'var(--radius-inputs)',
                    padding: '12px',
                  }}
                >
                  <div style={{ fontSize: '12px', fontWeight: 600, color: 'var(--color-acid-lime)', marginBottom: '4px' }}>
                    2. VOICEVOX のサーバーURLを設定
                  </div>
                  <div style={{ fontSize: '11.5px', color: 'var(--color-mist)', lineHeight: 1.6 }}>
                    一覧から <strong>[VOICEVOX]</strong> を選択し、サーバーURLに以下を入力します：
                    <div style={{ margin: '6px 0' }}>
                      <code
                        style={{
                          background: 'var(--color-obsidian)',
                          padding: '3px 8px',
                          borderRadius: '4px',
                          color: 'var(--color-paper)',
                          fontFamily: 'var(--font-mono)',
                        }}
                      >
                        http://127.0.0.1:50021
                      </code>
                    </div>
                    ※ APIキー欄は <strong>空欄のまま</strong> で構いません。
                  </div>
                </div>

                <div
                  style={{
                    background: 'var(--color-carbon)',
                    border: '1px solid var(--color-graphite)',
                    borderRadius: 'var(--radius-inputs)',
                    padding: '12px',
                  }}
                >
                  <div style={{ fontSize: '12px', fontWeight: 600, color: 'var(--color-acid-lime)', marginBottom: '4px' }}>
                    3. キャラクターと話者IDの選択
                  </div>
                  <div style={{ fontSize: '11.5px', color: 'var(--color-mist)', lineHeight: 1.6 }}>
                    YMM4 のキャラクター設定で「VOICEVOX」を選び、本アプリの「キャラクター管理」画面で登録されている話者（ID: 0, 1...）を指定します。
                    タイムラインにセリフを追加すると、Irodori-TTS の高速推論で自動音声合成されます！
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* わんコメ */}
          {activeTab === 'onecome' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div style={{ fontSize: '13px', color: 'var(--color-paper)', fontWeight: 590 }}>
                💬 わんコメ (OneCome) での配信読み上げ手順
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                <div
                  style={{
                    background: 'var(--color-carbon)',
                    border: '1px solid var(--color-graphite)',
                    borderRadius: 'var(--radius-inputs)',
                    padding: '12px',
                  }}
                >
                  <div style={{ fontSize: '12px', fontWeight: 600, color: 'var(--color-signal-teal)', marginBottom: '4px' }}>
                    1. わんコメの連携設定を開く
                  </div>
                  <div style={{ fontSize: '11.5px', color: 'var(--color-mist)', lineHeight: 1.6 }}>
                    わんコメ右上の <strong>[設定] → [連携] → [VOICEVOX]</strong> を選択します。
                  </div>
                </div>

                <div
                  style={{
                    background: 'var(--color-carbon)',
                    border: '1px solid var(--color-graphite)',
                    borderRadius: 'var(--radius-inputs)',
                    padding: '12px',
                  }}
                >
                  <div style={{ fontSize: '12px', fontWeight: 600, color: 'var(--color-signal-teal)', marginBottom: '4px' }}>
                    2. ポート番号と有効化
                  </div>
                  <div style={{ fontSize: '11.5px', color: 'var(--color-mist)', lineHeight: 1.6 }}>
                    ポート番号に <code style={{ color: 'var(--color-paper)', fontFamily: 'var(--font-mono)' }}>50021</code> を入力し、「有効にする」をオンにします。
                  </div>
                </div>

                <div
                  style={{
                    background: 'var(--color-carbon)',
                    border: '1px solid var(--color-graphite)',
                    borderRadius: 'var(--radius-inputs)',
                    padding: '12px',
                  }}
                >
                  <div style={{ fontSize: '12px', fontWeight: 600, color: 'var(--color-signal-teal)', marginBottom: '4px' }}>
                    3. 配信コメントのリアルタイム読み上げ
                  </div>
                  <div style={{ fontSize: '11.5px', color: 'var(--color-mist)', lineHeight: 1.6 }}>
                    YouTube Live や Twitch などの受信コメントが、低遅延で即座に Irodori-TTS の高品質ボイスで読み上げられます。
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* REST API & トラブルシューティング */}
          {activeTab === 'api' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div style={{ fontSize: '13px', color: 'var(--color-paper)', fontWeight: 590 }}>
                🛠️ 自作スクリプト・REST API 仕様
              </div>

              <div
                style={{
                  background: 'var(--color-carbon)',
                  border: '1px solid var(--color-graphite)',
                  borderRadius: 'var(--radius-inputs)',
                  padding: '12px',
                  fontSize: '11.5px',
                  color: 'var(--color-mist)',
                  lineHeight: 1.6,
                }}
              >
                本サーバーは公式 VOICEVOX Engine と同一のエンドポイントを提供しています。
                <ul style={{ paddingLeft: '20px', marginTop: '6px' }}>
                  <li><code>POST /audio_query?text=...&speaker=0</code> (音声クエリ生成)</li>
                  <li><code>POST /synthesis?speaker=0</code> (WAV音声合成)</li>
                  <li><code>GET /speakers</code> (登録話者一覧取得)</li>
                  <li><code>GET /version</code> (バージョン確認)</li>
                </ul>
              </div>

              <div
                style={{
                  background: 'rgba(235, 87, 87, 0.08)',
                  border: '1px solid rgba(235, 87, 87, 0.25)',
                  borderRadius: 'var(--radius-inputs)',
                  padding: '12px',
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: '10px',
                }}
              >
                <AlertTriangle size={16} style={{ color: 'var(--color-coral-red)', marginTop: '2px', flexShrink: 0 }} />
                <div>
                  <div style={{ fontSize: '12px', fontWeight: 600, color: 'var(--color-paper)' }}>
                    トラブルシューティング: 外部ソフトから接続できない場合
                  </div>
                  <div style={{ fontSize: '11.5px', color: 'var(--color-fog)', marginTop: '4px', lineHeight: 1.5 }}>
                    1. 公式 VOICEVOX や COEIROINK など、同じポート 50021 を使用するソフトが既に起動していないか確認してください。<br />
                    2. セキュリティソフトや Windows Defender ファイアウォールで 127.0.0.1 へのローカル通信がブロックされていないかご確認ください。
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* フッター */}
        <div
          style={{
            display: 'flex',
            justifyContent: 'flex-end',
            padding: '12px 20px',
            borderTop: '1px solid var(--color-graphite)',
            background: 'var(--color-carbon)',
          }}
        >
          <button
            type="button"
            className="btn-primary"
            onClick={onClose}
            style={{ fontSize: '12.5px', padding: '6px 18px' }}
          >
            閉じる
          </button>
        </div>
      </div>
    </div>
  );
};
