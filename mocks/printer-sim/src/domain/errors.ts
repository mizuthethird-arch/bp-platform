/** A rule the caller broke. The HTTP adapter turns the kind into a status. */
export class DomainError extends Error {
  readonly kind: 'not_found' | 'invalid';

  constructor(kind: DomainError['kind'], message: string) {
    super(message);
    this.kind = kind;
  }
}
