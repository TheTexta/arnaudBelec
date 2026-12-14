"use client";
import { useRef, useState } from "react";
export function Address({ email }: { email: string }) {
  const address = useRef<HTMLSpanElement>(null);
  const [message, setMessage] = useState("");
  async function copy() {
    try {
      await navigator.clipboard.writeText(email);
      setMessage("Copied");
    } catch {
      if (!address.current) return;
      const range = document.createRange();
      range.selectNodeContents(address.current);
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
      setMessage("Address selected. Use Copy.");
    }
  }
  return (
    <address>
      <a href={`mailto:${email}`}>
        <span ref={address}>{email}</span> ↗
      </a>
      <button onClick={copy}>Copy email</button> <span role="status">{message}</span>
    </address>
  );
}
