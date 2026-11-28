export function FolderOpenIcon({ size = 16, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className={className}>
      <path d="M3 18V6a1 1 0 011-1h5l2 2h7a1 1 0 011 1v2" />
      <path d="M3 18l2.6-7.2a1 1 0 01.9-.8H21l-2.8 8H3z" />
    </svg>
  );
}
