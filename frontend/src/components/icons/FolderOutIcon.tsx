/** Folder with an arrow leaving it: "Move out of folder". */
export function FolderOutIcon({ size = 16, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className}>
      <path d="M21 12V9a2 2 0 00-2-2h-8l-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2h7" />
      <path d="M16 19h6M19 16l3 3-3 3" />
    </svg>
  );
}
