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
          boxShadow: '0 24px 60px rgba(0, 0, 0, 0.7)',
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
              {step === 1 && '音声合成・声クローン'}
              {step === 2 && '演技・声質デザイン'}
              {step === 3 && '外部ソフト連携'}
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
                  次世代のリアルタイム・超高速音声合成エンジンへようこそ！
                  2つの最新公式モデルが W8A8 INT8 (ConvRot) 高速化済みで同梱されています。
                </p>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                <div
                  style={{
                    background: 'var(--color-carbon)',
                    border: '1px solid rgba(228, 242, 34, 0.2)',
                    borderRadius: 'var(--radius-inputs)',
                    padding: '14px',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '6px' }}>
                    <Zap size={16} style={{ color: 'var(--color-acid-lime)' }} />
                    <span style={{ fontSize: '13px', fontWeight: 600, color: 'var(--color-paper)' }}>
                      v4.1-Small (標準クリア)
                    </span>
                  </div>
                  <div style={{ fontSize: '11.5px', color: 'var(--color-fog)', lineHeight: 1.5 }}>
                    驚異的な軽さと自然な発音を両立。日常会話や解説動画のナレーションに最適な標準モデルです。
                  </div>
                </div>

                <div
                  style={{
                    background: 'var(--color-carbon)',
                    border: '1px solid rgba(2, 184, 204, 0.2)',
                    borderRadius: 'var(--radius-inputs)',
                    padding: '14px',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '6px' }}>
                    <Sparkles size={16} style={{ color: 'var(--color-signal-teal)' }} />
                    <span style={{ fontSize: '13px', fontWeight: 600, color: 'var(--color-paper)' }}>
                      v4.1-Anime (アニメ声特化)
                    </span>
                  </div>
                  <div style={{ fontSize: '11.5px', color: 'var(--color-fog)', lineHeight: 1.5 }}>
                    表現力豊かなアニメ・キャラクター音声に特化。感情の起伏やキャラクター性を生き生きと再現します。
                  </div>
                </div>
              </div>

              <div
                style={{
                  background: 'rgba(35, 37, 42, 0.5)',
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
                  モデルは「環境設定」タブからワンクリックでいつでも切り替え可能です。
                </span>
              </div>
            </div>
          )}

          {/* Step 1: 音声合成の基本 */}
          {step === 1 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', animation: 'fadeIn 0.2s ease' }}>
              <div>
                <h2 style={{ fontSize: '20px', fontWeight: 600, color: 'var(--color-paper)', marginBottom: '6px' }}>
                  ステップ 1: 声を作ってみよう
                </h2>
                <p style={{ fontSize: '13px', color: 'var(--color-mist)', lineHeight: 1.6 }}>
                  「音声合成」タブでテキストを入力し、生成ボタンを押すだけですぐに音声が作成されます。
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
                      真似したい声のクローン (Voice Clone)
                    </div>
                    <div style={{ fontSize: '11.5px', color: 'var(--color-fog)', marginTop: '2px', lineHeight: 1.5 }}>
                      数秒の短い音声（WAV/MP3）をドラッグ＆ドロップするだけで、その人の声質やトーンを忠実に再現します。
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
                      感情絵文字パレット (Emoji Modulation)
                    </div>
                    <div style={{ fontSize: '11.5px', color: 'var(--color-fog)', marginTop: '2px', lineHeight: 1.5 }}>
                      テキストの末尾に絵文字（😊 😭 😡 😮 など）を添えるだけで、AIが自動で喜びや怒り、驚きの抑揚をつけて発話します。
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
                      長文の一括生成 & 自動分割
                    </div>
                    <div style={{ fontSize: '11.5px', color: 'var(--color-fog)', marginTop: '2px', lineHeight: 1.5 }}>
                      長い文章も句読点で自動分割してリスト化。行ごとのプレビューや「⚡ すべての行を一括生成」が可能です。
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Step 2: 演技・声質デザイン */}
          {step === 2 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', animation: 'fadeIn 0.2s ease' }}>
              <div>
                <h2 style={{ fontSize: '20px', fontWeight: 600, color: 'var(--color-paper)', marginBottom: '6px' }}>
                  ステップ 2: 言葉で声の演技を指示する
                </h2>
                <p style={{ fontSize: '13px', color: 'var(--color-mist)', lineHeight: 1.6 }}>
                  「演技・声質デザイン」タブでは、文章で「どう話してほしいか」を指示するだけで、理想の声質や演技を生み出せます。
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
                    指示プロンプトの記述例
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
                    lineHeight: 1.5,
                  }}
                >
                  "落ち着いた大人の女性。少し微笑みながら、親しい友人に優しく語りかけるように。"
                </div>
                <div style={{ fontSize: '11px', color: 'var(--color-fog)' }}>
                  年齢、性別、話すスピード、感情、声のトーン、距離感などを自由に指定できます。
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
                  ワンクリックで使えるテンプレートボタン（落ち着いた女性、元気な少女、クールな青年、ナレーション等）も用意されています。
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
                  本アプリは起動中、バックグラウンドで **VOICEVOX 互換サーバー (ポート: 50021)** として動作します。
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
                  background: 'rgba(35, 37, 42, 0.6)',
                  border: '1px solid var(--color-graphite)',
                  borderRadius: 'var(--radius-inputs)',
                  padding: '12px 14px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '10px',
                }}
              >
                <Radio size={16} style={{ color: 'var(--color-pulse-green)', flexShrink: 0 }} />
                <span style={{ fontSize: '12px', color: 'var(--color-mist)' }}>
                  ヘッダー右上の <strong style={{ color: 'var(--color-paper)' }}>:50021</strong> バッジをクリックすると、いつでも詳しい設定手順とURLコピーを開けます。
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
