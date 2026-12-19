type NonRecord =
  | readonly unknown[]
  | ((...args: never[]) => unknown)
  | (abstract new (...args: never[]) => unknown);

export type ZipRecord<T> = [Extract<T, NonRecord>] extends [never]
  ? unknown
  : { readonly "Zip requires a record. Use Join for arrays and tuples": never };
