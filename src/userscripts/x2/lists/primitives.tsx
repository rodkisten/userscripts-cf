import type { ComponentProps } from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { clsx } from "clsx";
import styles from "@/userscripts/x2/lists/styles.module.css";

/** Small shadcn-style primitives, scoped to X2's Shadow DOM. */
const variants = cva(styles.button, {
  variants: {
    variant: { default: styles.primary, secondary: "", ghost: styles.ghost },
  },
  defaultVariants: { variant: "secondary" },
});
export type X2ButtonProps = ComponentProps<"button"> &
  VariantProps<typeof variants> & {
    asChild?: boolean;
  };
export function Button({ className, variant, asChild = false, ...props }: X2ButtonProps) {
  const Component = asChild ? Slot : "button";
  return <Component className={clsx(variants({ variant }), className)} {...props} />;
}
export function Input({ className, ...props }: ComponentProps<"input">) {
  return <input className={clsx(styles.input, className)} {...props} />;
}
