export class AnyConvError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'AnyConvError'
  }
}

export class UnsupportedConversionError extends AnyConvError {
  readonly from: string
  readonly to: string

  constructor(from: string, to: string) {
    super(`Conversion from "${from}" to "${to}" is not supported`)
    this.name = 'UnsupportedConversionError'
    this.from = from
    this.to = to
  }
}

export class UnrecognizedFormatError extends AnyConvError {
  constructor(detail = 'Could not detect the input format') {
    super(detail)
    this.name = 'UnrecognizedFormatError'
  }
}

export class ParseError extends AnyConvError {
  readonly format: string

  constructor(format: string, detail: string) {
    super(`Failed to parse ${format}: ${detail}`)
    this.name = 'ParseError'
    this.format = format
  }
}

export class WriteError extends AnyConvError {
  readonly format: string

  constructor(format: string, detail: string) {
    super(`Failed to write ${format}: ${detail}`)
    this.name = 'WriteError'
    this.format = format
  }
}
