import { useState, type ComponentPropsWithoutRef } from "react";
import { Eye, EyeOff } from "lucide-react";

export function PasswordInput(
  props: Omit<ComponentPropsWithoutRef<"input">, "type">,
) {
  const [visible, setVisible] = useState(false);
  const Icon = visible ? EyeOff : Eye;

  return (
    <span className="passwordInput">
      <input
        {...props}
        type={visible ? "text" : "password"}
        onChange={(event) => {
          if (!event.target.value) setVisible(false);
          props.onChange?.(event);
        }}
      />
      <button
        type="button"
        aria-label={visible ? "Hide password" : "Show password"}
        onClick={() => setVisible((value) => !value)}
      >
        <Icon size={18} aria-hidden="true" />
      </button>
    </span>
  );
}
