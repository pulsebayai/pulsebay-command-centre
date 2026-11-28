import { cx } from "./ui";

export function Logo({ light, product = "Command Centre" }: { light?: boolean; product?: string }) {
  return (
    <span className={cx("inline-flex items-baseline gap-2 select-none", light ? "text-white" : "text-ink")}>
      <span className="font-display text-[22px] tracking-tight leading-none">pulse<b className="font-bold">bay</b></span>
      <span className={cx("text-xs font-medium", light ? "text-[#B9CCE0]" : "text-ink-3")}>{product}</span>
    </span>
  );
}
