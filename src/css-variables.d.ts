// Lets style={{ '--tone': … }} set the variables the stylesheet uses.
import 'react';

declare module 'react' {
  interface CSSProperties {
    [variable: `--${string}`]: string | number | undefined;
  }
}
