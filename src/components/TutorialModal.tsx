import React, { useState } from 'react';
import {
  Sparkles,
  Zap,
  Mic,
  Smile,
  MessageSquareQuote,
  Radio,
  ChevronRight,
  ChevronLeft,
  X,
  Check,
  CheckCircle2,
} from 'lucide-react';

interface TutorialModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const TutorialModal: React.FC<TutorialModalProps> = ({ isOpen, onClose }) => {
  const [step, setStep] = useState<number>(0);
  const [dontShowAgain, setDontShowAgain] = useState<boolean>(true);

  if (!isOpen) return null;

  const totalSteps = 4;

  const handleFinish = () => {
    if (dontShowAgain) {
      localStorage.setItem('irodori_tutorial_completed', 'true');
    }
    onClose();
  };

  const handleNext = () => {
    if (step < totalSteps - 1) {
      setStep((prev) => prev + 1);
    } else {
      handleFinish();
    }
  };

  const handlePrev = () => {
    if (step > 0) {
      setStep((prev) => prev - 1);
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
          maxWidth: '640px',
          background: 'var(--color-obsidian)',
          border: '1px solid var(--color-graphite)',
          borderRadius: 'var(--radius-cards)',
          boxShadow: 'var(--shadow-floating)',
          overflow: 'hidden',
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        {/* モーダルヘッダー */}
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
            <span
              style={{
                display: 'inline-flex',
                padding: '4px 8px',
                borderRadius: 'var(--radius-badges)',
                background: 'rgba(228, 242, 34, 0.1)',
                color: 'var(--color-acid-lime)',
                fontSize: '11px',
                fontWeight: 600,
                letterSpacing: '0.05em',
              }}
            >
              STEP {step + 1} / {totalSteps}
            </span>
            <span style={{ fontSize: '13px', color: 'var(--color-mist)', fontWeight: 510 }}>
              {step === 0 && 'ようこそ'}
              {step === 1 && '音声合成・台本スタジオ'}
              {step === 2 && '演技・声質の指示 & タグ活用'}
              {step === 3 && '外部ソフト連携 & 便利な機能'}
            </span>
          </div>

          <button
            type="button"
            onClick={handleFinish}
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

        {/* モーダル本体コンテンツ */}
        <div style={{ padding: '24px', minHeight: '360px', display: 'flex', flexDirection: 'column' }}>
          {/* Step 0: ようこそ & モデル確認 */}
          {step === 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '18px', animation: 'fadeIn 0.2s ease' }}>
              <div>
                <h2 style={{ fontSize: '20px', fontWeight: 600, color: 'var(--color-paper)', marginBottom: '6px' }}>
                  Irodori-TTS Studio へようこそ
                </h2>
                <p style={{ fontSize: '13px', color: 'var(--color-mist)', lineHeight: 1.6 }}>
                  <strong>Python / PyTorch 不要</strong>で動作する、完全ネイティブ構成（Rust + <code style={{ color: 'var(--color-signal-teal)' }}>speech.cpp</code>）の超高速音声合成スタジオです。
                  <code style={{ color: 'var(--color-signal-teal)' }}>speech.cpp</code> バイナリは「環境設定」から取得でき、各モデル（GGUF）も初回利用時に自動ダウンロードされます。
                </p>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                <div
                  style={{
                    background: 'var(--color-carbon)',
                    border: '1px solid rgba(228, 242, 34, 0.25)',
                    borderRadius: 'var(--radius-inputs)',
                    padding: '14px',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '6px' }}>
                    <Zap size={16} style={{ color: 'var(--color-acid-lime)' }} />
                    <span style={{ fontSize: '13px', fontWeight: 600, color: 'var(--color-paper)' }}>
                      v5 Small MF（推奨・超高速）
                    </span>
                  </div>
                  <div style={{ fontSize: '11.5px', color: 'var(--color-fog)', lineHeight: 1.5 }}>
                    2〜4 ステップの高速 MeanFlow モデル。軽量量子化版（Q6_K / Q5_K / Q4_K）も選択でき、感情タグ・継続発話・最大 60 秒の一括合成に対応します。
                  </div>
                </div>

                <div
                  style={{
                    background: 'var(--color-carbon)',
                    border: '1px solid rgba(2, 184, 204, 0.25)',
                    borderRadius: 'var(--radius-inputs)',
                    padding: '14px',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '6px' }}>
                    <Sparkles size={16} style={{ color: 'var(--color-signal-teal)' }} />
                    <span style={{ fontSize: '13px', fontWeight: 600, color: 'var(--color-paper)' }}>
                      v5 Small（高品質・CFG）
                    </span>
                  </div>
                  <div style={{ fontSize: '11.5px', color: 'var(--color-fog)', lineHeight: 1.5 }}>
                    40 ステップ＋CFG 調整対応の高品質モデル。参照音声なしで言葉から声質を作れる <code style={{ color: 'var(--color-signal-teal)' }}>voice_caption</code>（声質説明）にも対応します。
                  </div>
                </div>
              </div>

              <div
                style={{
                  background: 'var(--surface-inset)',
                  border: '1px solid var(--color-graphite)',
                  borderRadius: 'var(--radius-inputs)',
                  padding: '12px',
                  fontSize: '12px',
                  color: 'var(--color-mist)',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '10px',
                }}
              >
                <CheckCircle2 size={16} style={{ color: 'var(--color-acid-lime)', flexShrink: 0 }} />
                <span>
                  起動時に <code style={{ color: 'var(--color-paper)' }}>speech serve</code> をバックグラウンドで事前起動（Eager Start）するため、初回生成から待たずに合成できます。
                </span>
              </div>
            </div>
          )}

          {/* Step 1: 音声合成・台本スタジオ */}
          {step === 1 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', animation: 'fadeIn 0.2s ease' }}>
              <div>
                <h2 style={{ fontSize: '20px', fontWeight: 600, color: 'var(--color-paper)', marginBottom: '6px' }}>
                  ステップ 1: 声と台本を作ってみよう
                </h2>
                <p style={{ fontSize: '13px', color: 'var(--color-mist)', lineHeight: 1.6 }}>
                  「音声合成」タブでテキストを入力し、再生・生成ボタンを押すだけですぐに音声が作成されます。
                </p>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                <div
                  style={{
                    background: 'var(--color-carbon)',
                    border: '1px solid var(--color-graphite)',
                    borderRadius: 'var(--radius-inputs)',
                    padding: '12px 14px',
                    display: 'flex',
                    alignItems: 'flex-start',
                    gap: '12px',
                  }}
                >
                  <Mic size={18} style={{ color: 'var(--color-acid-lime)', marginTop: '2px', flexShrink: 0 }} />
                  <div>
                    <div style={{ fontSize: '13px', fontWeight: 600, color: 'var(--color-paper)' }}>
                      声クローン（参照音声 8 秒自動最適化）
                    </div>
                    <div style={{ fontSize: '11.5px', color: 'var(--color-fog)', marginTop: '2px', lineHeight: 1.5 }}>
                      キャラクターや参照音声（WAV/MP3）を登録するだけで声質を再現。先頭無音をスキップし既定 8 秒へ自動最適化して高速に推論します。
                    </div>
                  </div>
                </div>

                <div
                  style={{
                    background: 'var(--color-carbon)',
                    border: '1px solid var(--color-graphite)',
                    borderRadius: 'var(--radius-inputs)',
                    padding: '12px 14px',
                    display: 'flex',
                    alignItems: 'flex-start',
                    gap: '12px',
                  }}
                >
                  <Smile size={18} style={{ color: 'var(--color-signal-teal)', marginTop: '2px', flexShrink: 0 }} />
                  <div>
                    <div style={{ fontSize: '13px', fontWeight: 600, color: 'var(--color-paper)' }}>
                      v5 感情タグ & 継続発話 (Continuing speech)
                    </div>
                    <div style={{ fontSize: '11.5px', color: 'var(--color-fog)', marginTop: '2px', lineHeight: 1.5 }}>
                      <code style={{ color: 'var(--color-signal-teal)' }}>[gentle, reassuring]</code> や <code style={{ color: 'var(--color-signal-teal)' }}>&lt;soft&gt;...&lt;/soft&gt;</code> 等のタグ記法や、前の行に続けて話す継続発話に対応。タグ付きテキストを直接貼り付けても分割されません。
                    </div>
                  </div>
                </div>

                <div
                  style={{
                    background: 'var(--color-carbon)',
                    border: '1px solid var(--color-graphite)',
                    borderRadius: 'var(--radius-inputs)',
                    padding: '12px 14px',
                    display: 'flex',
                    alignItems: 'flex-start',
                    gap: '12px',
                  }}
                >
                  <Zap size={18} style={{ color: 'var(--color-lavender)', marginTop: '2px', flexShrink: 0 }} />
                  <div>
                    <div style={{ fontSize: '13px', fontWeight: 600, color: 'var(--color-paper)' }}>
                      一括生成の即時停止 & マスター音量バー
                    </div>
                    <div style={{ fontSize: '11.5px', color: 'var(--color-fog)', marginTop: '2px', lineHeight: 1.5 }}>
                      複数行の一括生成中も「生成と再生を停止」で生成・自動再生を即座に中断可能。フッター右側の音量バーで再生音量もリアルタイム調整できます。
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Step 2: 演技・声質の指示 & タグ活用 */}
          {step === 2 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', animation: 'fadeIn 0.2s ease' }}>
              <div>
                <h2 style={{ fontSize: '20px', fontWeight: 600, color: 'var(--color-paper)', marginBottom: '6px' }}>
                  ステップ 2: 言葉やタグで演技・声質を指定する
                </h2>
                <p style={{ fontSize: '13px', color: 'var(--color-mist)', lineHeight: 1.6 }}>
                  「音声合成」タブ上部の <strong>声質・演技の指示プロンプト</strong> と、セリフ内の <strong>v5 タグ記法</strong> を組み合わせることで多彩な表現が可能です。
                </p>
              </div>

              <div
                style={{
                  background: 'var(--color-carbon)',
                  border: '1px solid rgba(228, 242, 34, 0.25)',
                  borderRadius: 'var(--radius-inputs)',
                  padding: '14px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '8px',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <MessageSquareQuote size={16} style={{ color: 'var(--color-acid-lime)' }} />
                  <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--color-paper)' }}>
                    指示プロンプト & v5 タグの記述例
                  </span>
                </div>
                <div
                  style={{
                    background: 'var(--color-obsidian)',
                    border: '1px solid var(--color-graphite)',
                    borderRadius: 'var(--radius-inputs)',
                    padding: '10px 12px',
                    fontFamily: 'var(--font-mono)',
                    fontSize: '11.5px',
                    color: 'var(--color-mist)',
                    lineHeight: 1.6,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '4px',
                  }}
                >
                  <div>話し方指示: 明るく元気な話し方（少し早口で親しみやすく）</div>
                  <div>セリフタグ: &lt;soft&gt;[gentle, reassuring]でしょ？[pause]また明日ね。&lt;/soft&gt;</div>
                </div>
                <div style={{ fontSize: '11px', color: 'var(--color-fog)', lineHeight: 1.5 }}>
                  参照音声なしで言葉だけから声色を作りたい場合は、モデルに <code style={{ color: 'var(--color-signal-teal)' }}>irodori-tts-v5</code> を選び、v5 機能欄の「声質説明 (voice_caption)」に入力してください。
                </div>
              </div>

              <div
                style={{
                  background: 'var(--color-carbon)',
                  border: '1px solid var(--color-graphite)',
                  borderRadius: 'var(--radius-inputs)',
                  padding: '12px 14px',
                  fontSize: '12px',
                  color: 'var(--color-mist)',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '10px',
                }}
              >
                <Sparkles size={16} style={{ color: 'var(--color-signal-teal)', flexShrink: 0 }} />
                <span>
                  1〜4 文字の極短文（「はい」「うん」等）も自動で安全長に補正されるため、相槌も途切れず高速に生成できます。
                </span>
              </div>
            </div>
          )}

          {/* Step 3: 外部ソフト連携 */}
          {step === 3 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', animation: 'fadeIn 0.2s ease' }}>
              <div>
                <h2 style={{ fontSize: '20px', fontWeight: 600, color: 'var(--color-paper)', marginBottom: '6px' }}>
                  ステップ 3: YMM4 や配信ソフトと連携する
                </h2>
                <p style={{ fontSize: '13px', color: 'var(--color-mist)', lineHeight: 1.6 }}>
                  本アプリは起動中、バックグラウンドで <strong>VOICEVOX 互換サーバー (ポート: 50021)</strong> として動作します。
                </p>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                <div
                  style={{
                    background: 'var(--color-carbon)',
                    border: '1px solid var(--color-graphite)',
                    borderRadius: 'var(--radius-inputs)',
                    padding: '14px',
                  }}
                >
                  <div style={{ fontSize: '13px', fontWeight: 600, color: 'var(--color-paper)', marginBottom: '6px' }}>
                    🎬 ゆっくりMovieMaker4 (YMM4)
                  </div>
                  <div style={{ fontSize: '11.5px', color: 'var(--color-fog)', lineHeight: 1.5 }}>
                    [ファイル] → [設定] → [ボイス] の VOICEVOX URL に <code style={{ color: 'var(--color-acid-lime)' }}>http://127.0.0.1:50021</code> を設定するだけ！
                  </div>
                </div>

                <div
                  style={{
                    background: 'var(--color-carbon)',
                    border: '1px solid var(--color-graphite)',
                    borderRadius: 'var(--radius-inputs)',
                    padding: '14px',
                  }}
                >
                  <div style={{ fontSize: '13px', fontWeight: 600, color: 'var(--color-paper)', marginBottom: '6px' }}>
                    💬 わんコメ (OneCome)
                  </div>
                  <div style={{ fontSize: '11.5px', color: 'var(--color-fog)', lineHeight: 1.5 }}>
                    [設定] → [連携] → [VOICEVOX] でポート <code style={{ color: 'var(--color-acid-lime)' }}>50021</code> を指定すれば、生配信のコメントを自動読み上げできます。
                  </div>
                </div>
              </div>

              <div
                style={{
                  background: 'var(--surface-inset)',
                  border: '1px solid var(--color-graphite)',
                  borderRadius: 'var(--radius-inputs)',
                  padding: '12px 14px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '10px',
                }}
              >
                <Radio size={16} style={{ color: 'var(--color-pulse-green)', flexShrink: 0 }} />
                <span style={{ fontSize: '12px', color: 'var(--color-mist)', lineHeight: 1.5 }}>
                  ヘッダー右上の <strong style={{ color: 'var(--color-paper)' }}>:50021</strong> バッジで詳しい外部連携手順、<strong>ライト / ダーク</strong> ボタンで画面テーマ、<strong>MCP (<code style={{ color: 'var(--color-signal-teal)' }}>irodori_mcp.exe</code>)</strong> で AI 連携も利用できます。
                </span>
              </div>
            </div>
          )}
        </div>

        {/* モーダルフッター（ナビゲーション） */}
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            padding: '14px 20px',
            borderTop: '1px solid var(--color-graphite)',
            background: 'var(--color-carbon)',
          }}
        >
          {/* ドットインジケーター & 次回表示しない */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
            <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
              {Array.from({ length: totalSteps }).map((_, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => setStep(idx)}
                  style={{
                    width: step === idx ? '20px' : '7px',
                    height: '7px',
                    borderRadius: '4px',
                    background: step === idx ? 'var(--color-acid-lime)' : 'var(--color-smoke)',
                    transition: 'all 0.2s ease',
                  }}
                  title={`ステップ ${idx + 1}`}
                />
              ))}
            </div>

            <label
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                fontSize: '11px',
                color: 'var(--color-fog)',
                cursor: 'pointer',
              }}
            >
              <input
                type="checkbox"
                checked={dontShowAgain}
                onChange={(e) => setDontShowAgain(e.target.checked)}
                style={{ accentColor: 'var(--color-acid-lime)', cursor: 'pointer' }}
              />
              <span>次回から起動時に表示しない</span>
            </label>
          </div>

          {/* 前へ・次へ / 開始ボタン */}
          <div style={{ display: 'flex', gap: '8px' }}>
            {step > 0 && (
              <button
                type="button"
                className="btn-secondary"
                onClick={handlePrev}
                style={{ fontSize: '12px', padding: '6px 12px' }}
              >
                <ChevronLeft size={14} />
                <span>前へ</span>
              </button>
            )}

            {step < totalSteps - 1 ? (
              <button
                type="button"
                className="btn-secondary"
                onClick={handleNext}
                style={{
                  fontSize: '12px',
                  padding: '6px 14px',
                  borderColor: 'var(--color-ash)',
                  color: 'var(--color-paper)',
                }}
              >
                <span>次へ</span>
                <ChevronRight size={14} />
              </button>
            ) : (
              <button
                type="button"
                className="btn-primary"
                onClick={handleFinish}
                style={{ fontSize: '12.5px', padding: '7px 18px' }}
              >
                <Check size={14} />
                <span>さっそく使ってみる</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
