import { useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Button } from '@/components/ui/button';
import { applyFormError } from './form-utils';

export default function AccountForm({
  schema,
  fields,
  defaultValues = {},
  action,
  onSuccess,
  submitLabel,
  successMessage,
  disabled = false,
}) {
  // Preserve input spelling (notably phone="") for PATCH semantics; the schema
  // still validates it, and the server applies the same shared normalization.
  const form = useForm({ resolver: zodResolver(schema, undefined, { raw: true }), defaultValues });
  const pending = useRef(false);
  const [succeeded, setSucceeded] = useState(false);
  const { errors, isSubmitting } = form.formState;
  const submit = form.handleSubmit(async (values) => {
    if (pending.current) return;
    pending.current = true;
    setSucceeded(false);
    form.clearErrors('root');
    try {
      const result = await action(values);
      await onSuccess?.(result);
      setSucceeded(true);
    } catch (error) {
      applyFormError(
        error,
        form,
        fields.map(({ name }) => name),
      );
    } finally {
      pending.current = false;
    }
  });

  return (
    <form onSubmit={submit} noValidate className="grid gap-5">
      <fieldset
        disabled={disabled || isSubmitting}
        className="grid min-w-0 gap-5 disabled:opacity-70"
      >
        {fields.map(({ name, label, type = 'text', autoComplete, hint }) => (
          <div key={name} className="grid gap-2">
            <label htmlFor={name} className="text-sm font-medium">
              {label}
            </label>
            <input
              id={name}
              type={type}
              autoComplete={autoComplete}
              {...form.register(name)}
              aria-invalid={Boolean(errors[name])}
              aria-describedby={errors[name] ? `${name}-error` : hint ? `${name}-hint` : undefined}
              className="min-h-11 w-full rounded-lg border border-input bg-background px-3 py-2 outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
            {hint && (
              <p id={`${name}-hint`} className="text-sm text-muted-foreground">
                {hint}
              </p>
            )}
            {errors[name] && (
              <p id={`${name}-error`} role="alert" className="text-sm text-destructive">
                {errors[name].message}
              </p>
            )}
          </div>
        ))}
        <Button type="submit" className="min-h-11">
          {isSubmitting ? 'Đang xử lý…' : submitLabel}
        </Button>
      </fieldset>
      {errors.root?.server && (
        <p role="alert" className="text-sm text-destructive">
          {errors.root.server.message}
        </p>
      )}
      {succeeded && successMessage && (
        <p role="status" className="text-sm text-primary">
          {successMessage}
        </p>
      )}
    </form>
  );
}
