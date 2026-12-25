const LONG = 500; // ms
const LONGEST_USE = 60_000;

/**
 * Un calcul long profite à tous ceux qui regardent la même page : son résultat sert pendant dix
 * fois sa durée, une minute au plus. En dessous d'une demi-seconde, il est refait à chaque fois.
 */
export class SharedResults<T> {
  private readonly results = new Map<string, { value: Promise<T>; until: number }>();

  get(key: string, compute: () => Promise<T>): Promise<T> {
    const start = Date.now();
    for (const [old, { until }] of this.results) if (until <= start) this.results.delete(old);
    const known = this.results.get(key);
    if (known) return known.value;

    const result = { value: compute(), until: Infinity }; // en cours : les suivants l'attendent
    this.results.set(key, result);
    result.value.then(
      () => {
        const took = Date.now() - start;
        result.until = took < LONG ? 0 : Date.now() + Math.min(LONGEST_USE, 10 * took);
      },
      () => this.results.delete(key),
    );
    return result.value;
  }
}
