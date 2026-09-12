import React, { useState } from 'react';

export interface EmojiDefinition {
  emoji: string;
  label: string;
  desc: string;
}

export const EMOJI_ITEMS: EmojiDefinition[] = [
  { emoji: '😊', label: '微笑み・穏やか', desc: '優しく和やかな微笑み、穏やかなトーン' },
  { emoji: '😃', label: '明るい笑顔・元気', desc: '口を開けた元気な笑顔、ポジティブなトーン' },
  { emoji: '😄', label: '満面の笑み・楽しげ', desc: '目を細めて笑う楽しそうなニュアンス' },
  { emoji: '😆', label: '大笑い・はしゃぎ', desc: '目をぎゅっと閉じて笑う、大はしゃぎや喜び' },
  { emoji: '🤣', label: '爆笑・大ウケ', desc: '転げ回って笑う、ユーモラスで大きな笑い' },
  { emoji: '😭', label: '号泣・悲哀', desc: '涙を流して激しく泣く、強い悲しみや感動' },
  { emoji: '🥺', label: 'うるうる・お願い', desc: '潤んだ瞳、甘えやおねだりのニュアンス' },
  { emoji: '😡', label: '怒り・憤怒', desc: '怒り顔、強い不満や怒声のニュアンス' },
  { emoji: '😮', label: '驚き・感嘆', desc: '口を開けて驚く、ぽかんとした声' },
  { emoji: '😲', label: '仰天・ショック', desc: '目を見開いた驚き、唖然・動揺した声' },
  { emoji: '😴', label: '眠気・居眠り', desc: '眠たげな声、脱力やあくびのニュアンス' },
  { emoji: '😌', label: '安堵・ほっと一息', desc: '安心した表情、穏やかに息をつく様子' },
  { emoji: '🤔', label: '思考・思案', desc: '顎に手を当てて考える、疑問や考察' },
  { emoji: '😍', label: '惚れ惚れ・デレ', desc: '目がハート、大好きな気持ちや熱狂' },
  { emoji: '💖', label: 'ときめき・愛', desc: 'きらめくハート、好意やキュンとする感情' },
  { emoji: '✨', label: 'きらめき・強調', desc: 'キラキラ、華やかさや強調のニュアンス' },
  { emoji: '🎉', label: 'お祝い・歓喜', desc: 'クラッカー、祝福やめでたい盛り上がり' },
  { emoji: '🔥', label: '情熱・気合', desc: '燃える炎、熱血やハイテンション' },
  { emoji: '🎵', label: '鼻歌・上機嫌', desc: '音符、軽やかなリズムや上機嫌な調子' },
  { emoji: '🎶', label: '歌・リズミカル', desc: '複数の音符、歌うような抑揚やメロディ' },
  { emoji: '👏', label: '拍手・賞賛', desc: 'パチパチ拍手、褒め称えるニュアンス' },
  { emoji: '🙏', label: 'お願い・感謝', desc: '合掌、頼み込む気持ちや「ありがとう」の感謝' },
  { emoji: '💡', label: 'ひらめき・発見', desc: '電球、良いアイデアを思いついた瞬間' },
  { emoji: '💬', label: '吹き出し・つぶやき', desc: '独り言、小声やつぶやきのニュアンス' },
];

interface EmojiPaletteProps {
  onInsertEmoji: (emoji: string) => void;
}

export const EmojiPalette: React.FC<EmojiPaletteProps> = ({ onInsertEmoji }) => {
  const [hoveredEmoji, setHoveredEmoji] = useState<EmojiDefinition | null>(null);

  return (
    <div className="emoji-palette" style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
        {EMOJI_ITEMS.map((item, i) => (
          <button
            key={i}
            type="button"
            className="emoji-btn"
            onClick={() => onInsertEmoji(item.emoji)}
            onMouseEnter={() => setHoveredEmoji(item)}
            onMouseLeave={() => setHoveredEmoji(null)}
            title={`${item.emoji} ${item.label} (${item.desc})`}
            aria-label={`${item.emoji} ${item.label}: ${item.desc}`}
          >
            {item.emoji}
          </button>
        ))}
      </div>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          fontSize: '11px',
          minHeight: '18px',
          padding: '3px 6px',
          borderTop: '1px solid rgba(255, 255, 255, 0.05)',
          color: hoveredEmoji ? 'var(--color-mist)' : 'var(--color-fog)',
        }}
      >
        {hoveredEmoji ? (
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <span style={{ fontSize: '13px' }}>{hoveredEmoji.emoji}</span>
            <strong style={{ color: 'var(--color-signal-teal)', fontWeight: 600 }}>{hoveredEmoji.label}</strong>
            <span style={{ color: 'var(--color-mist)' }}>— {hoveredEmoji.desc}</span>
          </div>
        ) : (
          <span style={{ opacity: 0.6 }}>
            絵文字にカーソルを合わせると説明が表示されます（クリックで台本に挿入）
          </span>
        )}
      </div>
    </div>
  );
};
