import { cloneElement, isValidElement, ReactElement, ReactNode, useId } from 'react';

interface ControlAriaProps {
  id: string;
  'aria-invalid'?: boolean;
  'aria-describedby'?: string;
}

export interface FormFieldProps {
  id?: string;
  label: ReactNode;
  srOnlyLabel?: boolean;
  hint?: ReactNode;
  error?: ReactNode;
  className?: string;
  labelClassName?: string;
  children: ReactElement<Record<string, unknown>> | ((props: ControlAriaProps) => ReactNode);
}

/**
 * Campo de formulário acessível com associação explícita <label htmlFor> ↔ <input id>,
 * aria-describedby para dicas/erros, aria-invalid e role="alert" para mensagens de erro.
 */
export function FormField({
  id,
  label,
  srOnlyLabel = false,
  hint,
  error,
  className = '',
  labelClassName = 'block text-xs font-medium text-slate-700 mb-1',
  children,
}: FormFieldProps) {
  const generatedId = useId();
  const fieldId = id ?? generatedId;
  const hintId = `${fieldId}-hint`;
  const errorId = `${fieldId}-error`;

  const describedByParts: string[] = [];
  if (hint) describedByParts.push(hintId);
  if (error) describedByParts.push(errorId);
  const describedBy = describedByParts.length > 0 ? describedByParts.join(' ') : undefined;

  const controlProps: ControlAriaProps = {
    id: fieldId,
    ...(error ? { 'aria-invalid': true } : {}),
    ...(describedBy ? { 'aria-describedby': describedBy } : {}),
  };

  let renderedControl: ReactNode;
  if (typeof children === 'function') {
    renderedControl = children(controlProps);
  } else if (isValidElement(children)) {
    const existingDescribedBy =
      typeof children.props['aria-describedby'] === 'string'
        ? children.props['aria-describedby']
        : undefined;
    const mergedDescribedBy = [existingDescribedBy, describedBy].filter(Boolean).join(' ') || undefined;
    renderedControl = cloneElement(children, {
      id: (children.props.id as string | undefined) ?? fieldId,
      ...(error && children.props['aria-invalid'] === undefined ? { 'aria-invalid': true } : {}),
      ...(mergedDescribedBy ? { 'aria-describedby': mergedDescribedBy } : {}),
    });
  } else {
    renderedControl = children;
  }

  return (
    <div className={className}>
      <label
        htmlFor={fieldId}
        className={srOnlyLabel ? 'sr-only' : labelClassName}
      >
        {label}
      </label>
      {renderedControl}
      {hint && (
        <p id={hintId} className="mt-1 text-xs text-slate-500">
          {hint}
        </p>
      )}
      {error && (
        <p id={errorId} role="alert" className="mt-1 text-xs font-medium text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}
