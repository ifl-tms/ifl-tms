export function Logo({ compact = false }: { compact?: boolean }) {
  return (
    <div className="flex items-center gap-2">
      <div className="grid h-8 w-8 shrink-0 place-items-center rounded-md bg-white text-[11px] font-black tracking-tight text-navy-900">IFL</div>
      {!compact && (
        <div className="leading-tight">
          <div className="text-sm font-bold text-white">IFL-TMS</div>
          <div className="text-[10px] tracking-wide text-navy-200 uppercase">I Freight Logistics</div>
        </div>
      )}
    </div>
  );
}
