"use client";

import dynamic from "next/dynamic";
import { useState } from "react";
import type { CSSProperties } from "react";
import type { BoxDimensions, FoldActionRequest, FoldSpeed } from "@/components/BoxScene";

// Three.jsはSSR非対応なのでdynamic importを使用
const BoxScene = dynamic(() => import("@/components/BoxScene"), { ssr: false });

const MIN_SIZE = 1;
const MAX_SIZE = 5;
const STEP = 0.5;

const PRESETS: { label: string; dims: BoxDimensions }[] = [
  { label: "立方体", dims: { width: 2, height: 2, depth: 2 } },
  { label: "直方体①", dims: { width: 3, height: 2, depth: 1.5 } },
  { label: "直方体②", dims: { width: 4, height: 2, depth: 1 } },
  { label: "直方体③", dims: { width: 2, height: 3, depth: 2.5 } },
];

const SPEED_OPTIONS: Array<{ value: FoldSpeed; label: string; icon: string }> = [
  { value: "fast", label: "はやい", icon: "⚡" },
  { value: "slow", label: "おそい", icon: "🐢" },
];

function SizeSlider({
  label,
  value,
  color,
  onChange,
}: {
  label: string;
  value: number;
  color: string;
  onChange: (v: number) => void;
}) {
  return (
    <div className="flex flex-col gap-1">
      <div className="flex justify-between items-center">
        <span className="text-base font-bold" style={{ color }}>
          {label}
        </span>
        <span
          className="text-lg font-bold px-2 py-0.5 rounded-lg text-white min-w-[3rem] text-center"
          style={{ backgroundColor: color }}
        >
          {value}
        </span>
      </div>
      <input
        type="range"
        min={MIN_SIZE}
        max={MAX_SIZE}
        step={STEP}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="size-slider w-full"
        style={{ "--slider-color": color } as CSSProperties}
      />
    </div>
  );
}

export default function Home() {
  const [dims, setDims] = useState<BoxDimensions>({ width: 2, height: 2, depth: 2 });
  const [showLabels, setShowLabels] = useState(true);
  const [showEdgeLengths, setShowEdgeLengths] = useState(false);
  const [foldSpeed, setFoldSpeed] = useState<FoldSpeed>("fast");
  const [actionRequest, setActionRequest] = useState<FoldActionRequest | null>(null);

  const triggerAction = (type: FoldActionRequest["type"]) => {
    setActionRequest((prev) => ({
      type,
      id: (prev?.id ?? 0) + 1,
    }));
  };

  return (
    <div
      className="flex flex-col h-dvh w-full"
      style={{ background: "linear-gradient(135deg, #e0f2fe 0%, #f0fdf4 100%)" }}
    >
      {/* ヘッダー */}
      <header className="flex items-center justify-between px-4 py-2 bg-white/80 backdrop-blur shadow-sm flex-shrink-0">
        <div className="flex items-center gap-2">
          <span className="text-2xl">📦</span>
          <h1 className="text-xl font-black text-slate-800">
            はこの<span className="text-blue-500">てんかいず</span>
          </h1>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => setShowLabels((v) => !v)}
            className={`flex items-center gap-1 px-3 py-1.5 rounded-full text-sm font-bold border-2 transition-all ${
              showLabels
                ? "bg-yellow-400 border-yellow-500 text-yellow-900"
                : "bg-white border-gray-200 text-gray-500"
            }`}
          >
            <span>{showLabels ? "🏷️" : "🚫"}</span>
            <span className="hidden sm:inline">めんの名前</span>
          </button>
          <button
            onClick={() => setShowEdgeLengths((v) => !v)}
            className={`flex items-center gap-1 px-3 py-1.5 rounded-full text-sm font-bold border-2 transition-all ${
              showEdgeLengths
                ? "bg-cyan-400 border-cyan-500 text-cyan-900"
                : "bg-white border-gray-200 text-gray-500"
            }`}
          >
            <span>{showEdgeLengths ? "📏" : "🚫"}</span>
            <span className="hidden sm:inline">辺の長さ</span>
          </button>
        </div>
      </header>

      {/* メインコンテンツ */}
      <div className="flex flex-1 overflow-hidden">
        {/* 3Dビュー */}
        <div className="flex-1 relative min-h-0">
          <BoxScene
            dimensions={dims}
            showLabels={showLabels}
            showEdgeLengths={showEdgeLengths}
            foldSpeed={foldSpeed}
            actionRequest={actionRequest}
          />

          {/* 状態インジケーター */}
          <div className="absolute top-3 left-1/2 -translate-x-1/2 pointer-events-none">
            <div className="px-4 py-1.5 rounded-full text-sm font-bold shadow-md transition-all bg-green-500 text-white">
              📄 てんかいず れんしゅう
            </div>
          </div>

          {/* 操作ヒント */}
          <div className="absolute bottom-3 left-1/2 -translate-x-1/2 pointer-events-none">
            <div className="bg-white/70 backdrop-blur px-3 py-1 rounded-full text-xs text-gray-600 shadow">
              👆 ドラッグでぐるぐる回せるよ
            </div>
          </div>
        </div>

        {/* サイドパネル */}
        <div className="w-64 sm:w-72 bg-white/90 backdrop-blur shadow-xl flex flex-col overflow-y-auto flex-shrink-0">
          {/* 練習モード案内 */}
          <div className="p-4 border-b">
            <div className="rounded-2xl border-2 border-sky-200 bg-sky-50 px-3 py-3 text-sm font-bold text-sky-900">
              右下の「つぎのもんだい」で
              <br />
              てんかいずがランダムに変わるよ
            </div>
          </div>

          <div className="p-4 border-b">
            <h2 className="text-base font-black text-slate-700 mb-3">⚡ うごくはやさ</h2>
            <div className="grid grid-cols-2 gap-2">
              {SPEED_OPTIONS.map((option) => (
                <button
                  key={option.value}
                  onClick={() => setFoldSpeed(option.value)}
                  className={`rounded-2xl border-2 px-3 py-3 text-sm font-black transition-all active:scale-95 ${
                    foldSpeed === option.value
                      ? "border-violet-500 bg-violet-100 text-violet-800"
                      : "border-slate-200 bg-white text-slate-500"
                  }`}
                >
                  <span className="mr-1">{option.icon}</span>
                  {option.label}
                </button>
              ))}
            </div>
            <p className="mt-2 text-xs font-bold text-slate-500">
              「おそい」は「はやい」の半分のはやさだよ
            </p>
          </div>

          <div className="p-4 border-b">
            <h2 className="text-base font-black text-slate-700 mb-3">🎬 まとめてうごかす</h2>
            <div className="grid grid-cols-1 gap-2">
              <button
                onClick={() => triggerAction("open_all")}
                className="rounded-2xl border-2 border-emerald-500 bg-emerald-100 px-3 py-3 text-sm font-black text-emerald-800 transition-all active:scale-95"
              >
                📄 ぜんぶ ひらく
              </button>
              <button
                onClick={() => triggerAction("close_all")}
                className="rounded-2xl border-2 border-indigo-500 bg-indigo-100 px-3 py-3 text-sm font-black text-indigo-800 transition-all active:scale-95"
              >
                📦 ぜんぶ とじる
              </button>
            </div>
            <p className="mt-2 text-xs font-bold text-slate-500">
              へんしゅう中でも押すと、りったい表示にもどってうごくよ
            </p>
          </div>

          {/* サイズ調整 */}
          <div className="p-4 border-b">
            <h2 className="text-base font-black text-slate-700 mb-3">📏 大きさをかえよう</h2>
            <div className="flex flex-col gap-3">
              <SizeSlider
                label="よこ (幅)"
                value={dims.width}
                color="#FF6B6B"
                onChange={(v) => setDims((d) => ({ ...d, width: v }))}
              />
              <SizeSlider
                label="たて (高さ)"
                value={dims.height}
                color="#45B7D1"
                onChange={(v) => setDims((d) => ({ ...d, height: v }))}
              />
              <SizeSlider
                label="おく (奥行き)"
                value={dims.depth}
                color="#4ECDC4"
                onChange={(v) => setDims((d) => ({ ...d, depth: v }))}
              />
            </div>
          </div>

          {/* プリセット */}
          <div className="p-4 border-b">
            <h2 className="text-base font-black text-slate-700 mb-2">🎲 かたちをえらぼう</h2>
            <div className="grid grid-cols-2 gap-2">
              {PRESETS.map((preset) => (
                <button
                  key={preset.label}
                  onClick={() => setDims(preset.dims)}
                  className="py-2 px-2 bg-gradient-to-br from-indigo-50 to-blue-100 border-2 border-indigo-200 rounded-xl text-xs font-bold text-indigo-700 hover:from-indigo-100 hover:to-blue-200 active:scale-95 transition-all"
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          {/* 面の色凡例 */}
          <div className="p-4">
            <h2 className="text-base font-black text-slate-700 mb-2">🎨 めんのいろ</h2>
            <div className="grid grid-cols-2 gap-1.5">
              {[
                { label: "まえ・うしろ", color: "#FF6B6B" },
                { label: "うえ・した", color: "#4ECDC4" },
                { label: "みぎ・ひだり", color: "#45B7D1" },
              ].map((item) => (
                <div key={item.label} className="flex items-center gap-1.5">
                  <div
                    className="w-4 h-4 rounded flex-shrink-0"
                    style={{ backgroundColor: item.color }}
                  />
                  <span className="text-xs text-gray-600">{item.label}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
