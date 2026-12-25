import { useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { Workspace } from '../../../shared/schemas/content';
import { ChatIcon } from './chat-icon';

export function nearBottom(view: Pick<HTMLElement, 'scrollHeight' | 'scrollTop' | 'clientHeight'>) {
  return view.scrollHeight - view.scrollTop - view.clientHeight <= 64;
}

export function useChatScroll() {
  const viewport = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  const [showJump, setShowJump] = useState(false);
  const jump = () => {
    following.current = true;
    setShowJump(false);
    if (viewport.current) viewport.current.scrollTop = viewport.current.scrollHeight;
  };
  useLayoutEffect(() => {
    const view = viewport.current;
    const body = content.current;
    if (!view || !body) return;
    const resize = new ResizeObserver(() => {
      if (!view.clientHeight) return;
      if (following.current) view.scrollTop = view.scrollHeight;
      else if (nearBottom(view)) {
        following.current = true;
        setShowJump(false);
      }
    });
    resize.observe(view);
    resize.observe(body);
    return () => resize.disconnect();
  }, []);
  const onScroll = () => {
    if (!viewport.current?.clientHeight) return;
    following.current = nearBottom(viewport.current);
    setShowJump(!following.current);
  };
  return { viewport, content, onScroll, showJump, jump };
}

export function Transcript({ scroll, children }: { scroll: ReturnType<typeof useChatScroll>; children: ReactNode }) {
  return <div className="chat-transcript">
    <div className="chat-history" ref={scroll.viewport} onScroll={scroll.onScroll}
      role="region" aria-label="Conversation" tabIndex={0}>
      <div className="chat-column" ref={scroll.content}>{children}</div>
    </div>
    {scroll.showJump && <button className="chat-jump" onClick={scroll.jump}>
      <ChatIcon name="down" />Jump to latest
    </button>}
  </div>;
}

export function ChatMessage({ message }: { message: Workspace['messages'][number] }) {
  const paragraph = useRef<HTMLParagraphElement>(null);
  const [selected, setSelected] = useState(false);
  const select = () => {
    const selection = window.getSelection();
    if (!selection || !paragraph.current) return;
    selection.selectAllChildren(paragraph.current);
    setSelected(true);
  };
  return <article className={`chat-message ${message.role}`} aria-label={message.role === 'user' ? 'You' : 'Assistant'}>
    <p className="preserve" ref={paragraph}>{message.text}</p>
    <div className="chat-copy">
      <button type="button" aria-label="Select message for copying" title="Select message for copying"
        onClick={select} onBlur={() => setSelected(false)}><ChatIcon name="select" /></button>
      {selected && <small role="status">Press Ctrl+C or ⌘C to copy</small>}
    </div>
  </article>;
}
