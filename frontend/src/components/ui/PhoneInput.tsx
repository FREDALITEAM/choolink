import {
  useCallback,
  useImperativeHandle,
  useRef,
  type ChangeEvent,
  type InputHTMLAttributes,
  type Ref,
} from "react";
import { normalizeGhanaPhoneInput } from "@/lib/format/phone";
import { Input } from "./Input";

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "inputMode" | "maxLength"> & {
  ref?: Ref<HTMLInputElement>;
};

/**
 * A Ghana number field with a fixed "+233" chip and a digits-only, nine-digit national part.
 */
export function PhoneInput({ placeholder = "241234567", ...props }: Props) {
  const { ref, onChange, value, defaultValue, ...inputProps } = props;
  const inputRef = useRef<HTMLInputElement>(null);
  const attachRef = useCallback((element: HTMLInputElement | null) => {
    inputRef.current = element;
    if (element) element.value = normalizeGhanaPhoneInput(element.value);
  }, []);
  useImperativeHandle(ref, () => inputRef.current!);
  const handleChange = (event: ChangeEvent<HTMLInputElement>) => {
    event.currentTarget.value = normalizeGhanaPhoneInput(event.currentTarget.value);
    onChange?.(event);
  };

  return (
    <Input
      ref={attachRef}
      type="text"
      inputMode="numeric"
      autoComplete="tel-national"
      prefix="+233"
      className="pl-[3.75rem]"
      pattern="[0-9]*"
      value={value === undefined ? undefined : normalizeGhanaPhoneInput(String(value))}
      defaultValue={
        defaultValue === undefined ? undefined : normalizeGhanaPhoneInput(String(defaultValue))
      }
      onChange={handleChange}
      placeholder={placeholder}
      {...inputProps}
    />
  );
}
