export type PipeStep = (this: void, input: never) => unknown;

export type RepeatedSteps<Steps extends readonly unknown[]> =
  number extends Steps["length"] ? unknown : never;

type Inputs<Input, Outputs extends readonly unknown[]> = [Input, ...Outputs];

// Shifting the output tuple gives the required input at each stage.
export type PipeSteps<Input, Outputs extends readonly unknown[]> = {
  [K in keyof Outputs]: (
    this: void,
    input: NoInfer<Inputs<Input, Outputs>[K & keyof Inputs<Input, Outputs>]>,
  ) => Outputs[K];
} & (number extends Outputs["length"] ? never : unknown);

export type PipeOutput<Outputs extends readonly unknown[]> =
  Outputs extends readonly [...unknown[], infer Output] ? Output : never;

export function runPipe(input: unknown, steps: readonly PipeStep[]): unknown {
  let value = input;
  for (const step of steps) {
    // The public method signature checks each preceding output against the next input.
    value = Reflect.apply(step, undefined, [value]);
  }
  return value;
}
