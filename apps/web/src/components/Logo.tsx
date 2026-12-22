/** The colophon: an engraved serif V over a gold rule. Source: public/logo.svg */
export function Mark({ className = 'size-9' }: { className?: string }) {
  return <img src={`${import.meta.env.BASE_URL}logo.svg`} alt="" className={className} width={36} height={36} />
}

export function Wordmark({ compact = false }: { compact?: boolean }) {
  return (
    <span className="flex items-center gap-2.5">
      <Mark className={compact ? 'size-8' : 'size-10'} />
      <span className="leading-none">
        <span className="block font-serif text-[1.6rem] font-semibold tracking-tight">Verity</span>
        {!compact && <span className="mt-1 block text-[0.7rem] text-muted">Writing and originality</span>}
      </span>
    </span>
  )
}
