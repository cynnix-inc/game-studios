import React from 'react';

/**
 * Marks an icon inside a labelled control as decorative. The control owns the spoken name, so a
 * screen reader (TalkBack especially) must not read the drawing a second time.
 */
export function decorative(icon: React.ReactNode): React.ReactNode {
  return React.isValidElement(icon)
    ? React.cloneElement(icon as React.ReactElement<{ 'aria-hidden'?: boolean }>, { 'aria-hidden': true })
    : icon;
}
