// The project has no @types/react; this lets our own components take a `key`.
declare namespace JSX {
  interface IntrinsicAttributes { key?: string | number }
}
