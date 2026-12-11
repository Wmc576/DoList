import { useEffect, useRef, useState } from 'react';

/**
 * 让「被移除的条目」先播完退场动画再从列表里消失。
 *
 * 直接删掉 DOM 会硬闪一下，看不出发生了什么；这里把即将消失的 id 记下来，
 * 等动画结束（或超时兜底）后再通知调用方真正刷新数据。
 */
export function useExitingItems(ms = 280) {
  const [exiting, setExiting] = useState<string[]>([]);
  const timers = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());

  useEffect(() => {
    const map = timers.current;
    return () => { map.forEach(t => clearTimeout(t)); map.clear(); };
  }, []);

  /** 播放退场动画，动画结束后执行 remove（通常是重新拉取数据） */
  const exitThen = (id: string, remove: () => void | Promise<void>) => {
    // 系统设置了「减少动效」就直接删，不做位移
    const reduced = typeof window !== 'undefined'
      && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduced) { void remove(); return; }
    setExiting(prev => (prev.includes(id) ? prev : [...prev, id]));
    const timer = setTimeout(async () => {
      timers.current.delete(id);
      try { await remove(); } finally {
        setExiting(prev => prev.filter(x => x !== id));
      }
    }, ms);
    timers.current.set(id, timer);
  };

  const isExiting = (id: string) => exiting.includes(id);

  return { exiting, isExiting, exitThen };
}
