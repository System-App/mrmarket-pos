import { options, type VNode } from 'preact';

// Preact 11 no longer turns `style={{ width: 240 }}` into "240px" (only
// preact/compat does). This restores that behaviour for our own components,
// with the same list of unitless properties Preact uses (flex, opacity,
// z-index, line-height, font-weight, order...).
const IS_NON_DIMENSIONAL = /^(-|f[lo].*[^se]$|g.{5,}[^ps]$|z|o[pr]|(W.{5})?[lL]i.*(t|mp)$|an|(bo|s).{4}Im|sca|m.{6}[ds]|ta|c.*[st]$|wido|ini|asp|fill|st)/;

export function installStylePx(): void {
  const previous = options.vnode;
  options.vnode = (vnode: VNode) => {
    const props = vnode.props as { style?: unknown } | null;
    const style = props?.style;
    if (typeof vnode.type === 'string' && style && typeof style === 'object' && (style as object).constructor === Object) {
      let copy: Record<string, unknown> | null = null;
      for (const key in style as Record<string, unknown>) {
        const v = (style as Record<string, unknown>)[key];
        if (typeof v === 'number' && !IS_NON_DIMENSIONAL.test(key)) {
          copy ??= { ...(style as Record<string, unknown>) };
          copy[key] = `${v}px`;
        }
      }
      if (copy) props!.style = copy;
    }
    previous?.(vnode);
  };
}
