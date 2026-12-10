/**
 * BIGO LIVE V6 — YYProto Binary & WebSocket Frame Parser (Offline & Authorized Event Decoding)
 *
 * Implements exact little-endian serialization/deserialization matching `sg.bigo.live.d8h`
 * from BIGO LIVE APK v6.55.2 (`C:\Users\User\Desktop\bigogreedy\sources\sg\bigo\live\d8h.java`),
 * and fixes the `eid = NaN` and `unsupported uri` defects in WebSocket diagnostic frame handling.
 */

export type ParsedFrameKind =
  | 'TEXT_PREFIXED_JSON'
  | 'UNPREFIXED_JSON'
  | 'UNSUPPORTED_URI'
  | 'BINARY_YYPROTO'
  | 'MALFORMED_FRAME';

export interface ParsedWsFrame {
  kind: ParsedFrameKind;
  valid: boolean;
  /** Numeric event ID (`eid`), guaranteed to be a finite integer or `null` (never `NaN`) */
  eid: number | null;
  /** Pipe-notation URI if present, e.g. `2001|23` */
  pipeUri: string | null;
  /** Inner broadcast URI (`oriUri`) when wrapped inside `2584` (`NORMAL_TEXT`) */
  oriUri: string | null;
  /** True when the server explicitly rejected an operation with `unsupported uri` */
  isUnsupportedUri: boolean;
  /** Parsed JSON or binary-decoded object payload */
  payload: any;
  /** Safe diagnostic summary for logging */
  diagnosticSummary: string;
  /** Raw frame length in bytes */
  byteLength: number;
}

// ============================================================================
// Section 4: Lottery Protocol Data Models (APK v6.55.2 `sg.bigo.live.lotterytools.protocol`)
// ============================================================================

export interface DecodedRoomLotteryActMember {
  anchorIcon: string;   // z: String (d8h.X)
  anchorUid: number;    // y: int32
  anchorName: string;   // x: String (d8h.X)
  roomId: string;       // w: int64 (uint64 string)
  cond: number;         // v: int32 (1=Send Gift, 2=Say Password, 3=Share Room)
  condLabel: string;
  prizeType: number;    // u: int32 (1=Beans/Coins, 2=Diamonds, 3=Self-Defined Prize)
  prizeNum: number;     // a: int32
}

export interface DecodedPCS_RoomLotteryGetActListReq {
  uri: 479727;
  seqId: number;        // z: int32
  anchorUid: number;    // y: int32
  version: number;      // x: int32 (default = 2)
}

export interface DecodedPCS_RoomLotteryGetActListRes {
  uri: 479983;
  seqId: number;                     // z: int32
  resCode: number;                   // y: int32
  webUrl: string;                    // x: String
  userInBlackList: number;           // w: int32
  anchorInBlackWhiteList: number;    // v: int32
  actList: DecodedRoomLotteryActMember[]; // u: ArrayList<RoomLotteryActMember>
  buttonVisible: number;             // a: int32
}

export interface DecodedPCS_GetRoomLotteryReq {
  uri: 570863;
  seqId: number;        // z: int32
  anchorUid: number;    // y: int32
  roomId: string;       // x: int64
  actId: string;        // w: String
}

export interface DecodedPCS_GetRoomLotteryRes {
  uri: 571119;
  seqId: number;        // z: int32
  resCode: number;      // y: int32 (0/200=Success, 201/500=Failed per LotteryToolsListViewModel$takeAward$1)
}

export interface DecodedPCS_RoomLotteryGetRafflePopupReq {
  uri: 336111;
  seqId: number;        // z: int32
  anchorUid: number;    // y: int32
  roomId: string;       // x: int64
  version: number;      // w: int32 (default = 2)
  roomType: number;     // v: int32
}

export interface DecodedPCS_RoomLotteryGetRafflePopupRes {
  uri: 336367;
  seqId: number;        // z: int32
  resCode: number;      // y: int32
  cond: number;         // x: int32
  giftId: number;       // w: int32
  prize: number;        // v: int32
  prizeNum: number;     // u: int32
  prizePersonNum: number; // a: int32
  drawCountdown: number;  // b: int32
  sponsor: number;      // c: int32
  roomId: string;       // d: int64
  nickName: string;     // e: String
  icon: string;         // f: String
  actId: string;        // g: String
  content: string;      // h: String
  selfDefinePrize: string; // i: String
  condFinish: Record<string, number>; // j: HashMap<String, Byte>
  meetCondNum: number;  // k: int32
  refuseParticipateType: number; // l: int32
  isInBlackList: number; // m: int32
  link: string;         // n: String
  endLotteryCountdown: number; // o: int32
  joinType: number;     // p: int32
  remindGetAwardUrl: string; // q: String
}

export interface DecodedPCS_RoomLotteryFinishCondReq {
  uri: 336623;
  seqId: number;        // z: int32
  anchorUid: number;    // y: int32
  roomId: string;       // x: int64
  shareRoom: number;    // w: byte
  content: string;      // v: String
  actId: string;        // u: String
}

export interface DecodedPCS_RoomLotteryFinishCondRes {
  uri: 336879;
  seqId: number;        // z: int32
  resCode: number;      // y: int32
  actId: string;        // x: String
}

export interface DecodedPSC_RoomLotteryStartNotify {
  uri: 335855;
  seqId: number;        // z: int32
  drawCountdown: number;// y: int32
  roomId: string;       // x: int64
  actId: string;        // w: String
}

export interface DecodedPSC_RoomLotteryPrizeNotify {
  uri: 337135;
  seqId: number;        // z: int32
  isWin: number;        // y: byte (1=win, 0=no win)
  prize: number;        // x: int32
  prizeNum: number;     // w: int32
  finishPeopleNum: number; // v: int32
  roomId: string;       // u: int64
  selfDefinePrize: string; // a: String
  link: string;         // b: String
  actId: string;        // c: String
  sponsorUid: number;   // d: int32
}

// ============================================================================
// Section 8: PlayCenter & WebGame Data Models (`sg.bigo.live.protocol.room.playcenter`)
// ============================================================================

export interface DecodedEntranceInfoV6 {
  showUrl: string;      // z: String (icon URL)
  linkUrl: string;      // y: String (H5 game URL)
  activityId: number;   // x: int32
  comment: string;      // w: String (display name / title)
  webShowType: number;  // v: int32
  deepLink: string;     // u: String
  gameId: number;       // a: int32
}

export interface DecodedWebGameData {
  height: number;
  iconUrl: string;
  gameUrl: string;
  activityName: string;
  fullScreenUrl: string;
  floatGameUrl: string;
}

export interface DecodedPCS_QryPlayCenterCfgV6Req {
  uri: 481007;
  seqId: number;        // z: int32
  uid: number;          // y: int32
  roleType: number;     // x: int32
  version: number;      // w: int32 (default = 33)
  flag: number;         // v: int32
  roomtype: number;     // u: int32
  anchorUid: number;    // a: int32
  isPrivate: number;    // b: byte
  cliVer: string;       // c: String
  plat: number;         // d: byte
  ABFlag: number;       // e: int32
  clientVersion: number;// f: int32
  others: Record<string, string>; // g: HashMap<String, String>
}

export interface DecodedPCS_QryPlayCenterCfgV6Res {
  uri: 481263;
  seqId: number;                  // z: int32
  resCode: number;                // y: int32
  entrance: DecodedEntranceInfoV6[]; // x: ArrayList<EntranceInfoV6>
  roomShowUrl: string;            // w: String
  roomLinkUrl: string;            // v: String
  playCenterIcons: string[];      // u: ArrayList<String>
  introPageUrl: string;           // b: String
  pkValidValue: number;           // c: int32
  forceInsert: Record<number, number>; // d: HashMap<Integer, Integer>
  redPointEndTimestamp: Record<number, number>; // e: HashMap<Integer, Integer>
  isFunkieShowPlayCenter: number; // h: int32
  topActIds: number[];            // j: ArrayList<Integer>
}

// ============================================================================
// Linkd Handshake Protocol Models (`sg.bigo.sdk.network.proto.linkd`)
// ============================================================================

export interface DecodedPCS_PrepareLoginLinkd {
  uri: 512279;                    // (2001 << 8) | 23
  uid: number;                    // int32
  cookie: Buffer;                 // byte[] (d8h.L / d8h.W uint16LE len)
  secret: string;                 // String
  userName: string;               // String
  deviceId: string;               // String
  userFlag: number;               // int32
  status: number;                 // int16
  sdkVersion: number;             // int32
  lang: number;                   // int16
  clientVersionCode: number;      // int16
  clientType: number;             // byte
  clientOsVer: number;            // int16
  clientIp: number;               // int32
  proxySwitch: number;            // int16
  proxyTimestamp: number;         // int32
  mcc: string;                    // String
  mnc: string;                    // String
  countryCode: string;            // String
  securityPacket: Buffer;         // byte[] (d8h.L / d8h.W uint16LE len)
  uuid: number;                   // int32
  others: Record<string, string>; // Map<String, String>
}

export interface DecodedPCS_PrepareLoginLinkdRes {
  uri: 512535;                    // (2002 << 8) | 23
  uid: number;                    // z: int32
  res: number;                    // y: int32 (200 = OK)
  clientIp: number;               // x: int32
  w: number;                      // w: int32
  v: number;                      // v: int32
  extInfo: Record<string, string>;// a: HashMap<String, String>
}

export interface DecodedPCS_LoginLinkd {
  uri: 512791;                    // (2003 << 8) | 23
  z: string;                      // z: String
}

export interface DecodedPCS_LoginLinkdRes {
  uri: 513047;                    // (2004 << 8) | 23
  res: number;                    // z: int32
}

// ============================================================================
// Little-Endian YYProto ByteBuffer Reader & Writer (`sg.bigo.live.d8h` parity)
// ============================================================================

export class YYProtoReader {
  private buf: Buffer;
  public offset: number;

  constructor(buf: Buffer, initialOffset = 0) {
    this.buf = buf;
    this.offset = initialOffset;
  }

  public hasRemaining(bytes = 1): boolean {
    return this.offset + bytes <= this.buf.length;
  }

  public readByte(): number {
    if (!this.hasRemaining(1)) throw new RangeError('BufferUnderflowException in readByte');
    const v = this.buf.readInt8(this.offset);
    this.offset += 1;
    return v;
  }

  public readInt16(): number {
    if (!this.hasRemaining(2)) throw new RangeError('BufferUnderflowException in readInt16');
    const v = this.buf.readInt16LE(this.offset);
    this.offset += 2;
    return v;
  }

  public readUInt16(): number {
    if (!this.hasRemaining(2)) throw new RangeError('BufferUnderflowException in readUInt16');
    const v = this.buf.readUInt16LE(this.offset);
    this.offset += 2;
    return v;
  }

  public readInt32(): number {
    if (!this.hasRemaining(4)) throw new RangeError('BufferUnderflowException in readInt32');
    const v = this.buf.readInt32LE(this.offset);
    this.offset += 4;
    return v;
  }

  public readUInt32(): number {
    if (!this.hasRemaining(4)) throw new RangeError('BufferUnderflowException in readUInt32');
    const v = this.buf.readUInt32LE(this.offset);
    this.offset += 4;
    return v;
  }

  public readInt64String(): string {
    if (!this.hasRemaining(8)) throw new RangeError('BufferUnderflowException in readInt64String');
    const v = this.buf.readBigUInt64LE(this.offset);
    this.offset += 8;
    return v.toString();
  }

  /**
   * Matches `d8h.X(ByteBuffer)`: reads uint16LE length followed by UTF-8 string bytes.
   */
  public readShortString(): string {
    if (!this.hasRemaining(2)) throw new RangeError('BufferUnderflowException in readShortString header');
    const len = this.buf.readUInt16LE(this.offset);
    this.offset += 2;
    if (len === 0) return '';
    if (!this.hasRemaining(len)) throw new RangeError(`BufferUnderflowException in readShortString body (len=${len})`);
    const str = this.buf.subarray(this.offset, this.offset + len).toString('utf8');
    this.offset += len;
    return str;
  }

  /**
   * Matches `d8h.W(ByteBuffer)`: reads uint16LE length followed by raw byte[] slice.
   */
  public readByteArray16(): Buffer {
    if (!this.hasRemaining(2)) throw new RangeError('BufferUnderflowException in readByteArray16 header');
    const len = this.buf.readUInt16LE(this.offset);
    this.offset += 2;
    if (len === 0) return Buffer.alloc(0);
    if (!this.hasRemaining(len)) throw new RangeError(`BufferUnderflowException in readByteArray16 body (len=${len})`);
    const slice = Buffer.from(this.buf.subarray(this.offset, this.offset + len));
    this.offset += len;
    return slice;
  }
}

export class YYProtoWriter {
  private chunks: Buffer[] = [];

  public writeByte(v: number): this {
    const b = Buffer.alloc(1);
    b.writeInt8(v, 0);
    this.chunks.push(b);
    return this;
  }

  public writeInt16(v: number): this {
    const b = Buffer.alloc(2);
    b.writeInt16LE(v, 0);
    this.chunks.push(b);
    return this;
  }

  public writeInt32(v: number): this {
    const b = Buffer.alloc(4);
    b.writeInt32LE(v | 0, 0);
    this.chunks.push(b);
    return this;
  }

  public writeInt64(v: bigint | string | number): this {
    const b = Buffer.alloc(8);
    b.writeBigUInt64LE(BigInt(v), 0);
    this.chunks.push(b);
    return this;
  }

  /**
   * Matches `d8h.K(ByteBuffer, String)`: writes uint16LE byte length followed by UTF-8 bytes.
   */
  public writeShortString(str: string | null | undefined): this {
    if (!str) {
      const b = Buffer.alloc(2);
      b.writeUInt16LE(0, 0);
      this.chunks.push(b);
      return this;
    }
    const strBytes = Buffer.from(str, 'utf8');
    const hdr = Buffer.alloc(2);
    hdr.writeUInt16LE(strBytes.length, 0);
    this.chunks.push(hdr, strBytes);
    return this;
  }

  /**
   * Matches `d8h.L(ByteBuffer, byte[])`: writes uint16LE length followed by raw byte[].
   */
  public writeByteArray16(bytes: Buffer | Uint8Array | null | undefined): this {
    if (!bytes || bytes.length === 0) {
      const b = Buffer.alloc(2);
      b.writeUInt16LE(0, 0);
      this.chunks.push(b);
      return this;
    }
    const buf = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes);
    const hdr = Buffer.alloc(2);
    hdr.writeUInt16LE(buf.length, 0);
    this.chunks.push(hdr, buf);
    return this;
  }

  public toPayloadBuffer(): Buffer {
    return Buffer.concat(this.chunks);
  }

  /**
   * Matches `d8h.Q(int uri, rgl proto)`: wraps payload in 10-byte YYProto frame header
   * `[uint32LE totalLength][uint32LE uri][uint16LE reserve=200][payload]`
   */
  public toFramedPacket(uri: number, reserve = 200): Buffer {
    const body = this.toPayloadBuffer();
    const hdr = Buffer.alloc(10);
    hdr.writeUInt32LE(body.length + 10, 0);
    hdr.writeUInt32LE(uri >>> 0, 4);
    hdr.writeUInt16LE(reserve, 8);
    return Buffer.concat([hdr, body]);
  }
}

export class BigoProtocolParser {
  /**
   * Converts `"serviceId|typeId"` notation into numeric URI `(serviceId << 8) | typeId`
   * using unsigned 32-bit arithmetic.
   */
  public static toUri(pipeStr: string): string {
    const parts = pipeStr.split('|');
    if (parts.length !== 2) {
      throw new Error(`Invalid pipe URI notation: "${pipeStr}"`);
    }
    const a = Number(parts[0].trim());
    const b = Number(parts[1].trim());
    if (!Number.isInteger(a) || !Number.isInteger(b) || a < 0 || b < 0) {
      throw new Error(`Non-integer components in pipe URI: "${pipeStr}"`);
    }
    return String(((a << 8) | b) >>> 0);
  }

  /**
   * Safely parses any incoming WebSocket frame (text or binary) without ever producing `eid = NaN`
   * or misinterpreting unprefixed JSON `{...}` as `eid = 0` (`END_ROOM`).
   */
  public static parseWsFrame(raw: Buffer | ArrayBuffer | Buffer[] | string): ParsedWsFrame {
    const buf: Buffer = typeof raw === 'string'
      ? Buffer.from(raw, 'utf8')
      : Buffer.isBuffer(raw)
      ? raw
      : Array.isArray(raw)
      ? Buffer.concat(raw)
      : Buffer.from(raw);

    const byteLength = buf.length;
    if (byteLength === 0) {
      return {
        kind: 'MALFORMED_FRAME',
        valid: false,
        eid: null,
        pipeUri: null,
        oriUri: null,
        isUnsupportedUri: false,
        payload: null,
        diagnosticSummary: 'Empty 0-byte frame received',
        byteLength: 0
      };
    }

    // 1. Check if this is a binary YYProto packet: [uint32LE totalLen === buf.length][uint32LE uri][uint16LE reserve (200 or 0)]
    if (byteLength >= 10) {
      const declaredLen = buf.readUInt32LE(0);
      const uri = buf.readUInt32LE(4);
      const reserve = buf.readUInt16LE(8);
      if (declaredLen === byteLength && (reserve === 200 || reserve === 0) && uri > 0) {
        try {
          const decoded = this.decodeBinaryByUri(uri, buf.subarray(10));
          return {
            kind: 'BINARY_YYPROTO',
            valid: true,
            eid: uri,
            pipeUri: null,
            oriUri: String(uri),
            isUnsupportedUri: false,
            payload: decoded,
            diagnosticSummary: `Decoded binary YYProto packet URI=${uri} (${byteLength} bytes)`,
            byteLength
          };
        } catch (err: any) {
          return {
            kind: 'MALFORMED_FRAME',
            valid: false,
            eid: uri,
            pipeUri: null,
            oriUri: String(uri),
            isUnsupportedUri: false,
            payload: null,
            diagnosticSummary: `Binary YYProto decode error for URI=${uri}: ${err.message}`,
            byteLength
          };
        }
      } else if (declaredLen > byteLength && declaredLen <= 65536 && reserve === 200 && uri > 0) {
        return {
          kind: 'MALFORMED_FRAME',
          valid: false,
          eid: uri,
          pipeUri: null,
          oriUri: String(uri),
          isUnsupportedUri: false,
          payload: null,
          diagnosticSummary: `Truncated binary YYProto packet for URI=${uri}: declaredLen=${declaredLen}, actual=${byteLength}`,
          byteLength
        };
      }
    }

    // 2. Inspect as UTF-8 text frame
    const str = buf.toString('utf8').trim();

    // Check for explicit `unsupported uri` server rejection before attempting numeric `eid` parsing
    if (/^unsupported\s*uri/i.test(str)) {
      let extraPayload: any = null;
      const braceIdx = str.indexOf('{');
      if (braceIdx !== -1) {
        try {
          extraPayload = JSON.parse(str.slice(braceIdx));
        } catch {
          extraPayload = { rawSuffix: str.slice(braceIdx) };
        }
      }
      return {
        kind: 'UNSUPPORTED_URI',
        valid: true,
        eid: null, // Never NaN!
        pipeUri: null,
        oriUri: extraPayload?.oriUri ? String(extraPayload.oriUri) : null,
        isUnsupportedUri: true,
        payload: extraPayload || { error: 'unsupported uri', rawText: str.slice(0, 120) },
        diagnosticSummary: `Server rejected request with 'unsupported uri' (gateway does not support this URI on web WebSocket)`,
        byteLength
      };
    }

    const braceIdx = str.indexOf('{');
    if (braceIdx === -1) {
      return {
        kind: 'MALFORMED_FRAME',
        valid: false,
        eid: null,
        pipeUri: null,
        oriUri: null,
        isUnsupportedUri: false,
        payload: null,
        diagnosticSummary: `Non-JSON text frame (${byteLength} bytes): ${str.slice(0, 80)}`,
        byteLength
      };
    }

    const prefix = str.slice(0, braceIdx).trim();
    const jsonSlice = str.slice(braceIdx);

    let parsedJson: any;
    try {
      parsedJson = JSON.parse(jsonSlice);
    } catch (err: any) {
      return {
        kind: 'MALFORMED_FRAME',
        valid: false,
        eid: null,
        pipeUri: null,
        oriUri: null,
        isUnsupportedUri: false,
        payload: null,
        diagnosticSummary: `Malformed JSON payload after prefix "${prefix}": ${err.message}`,
        byteLength
      };
    }

    // Check if payload itself reports `unsupported uri`
    const payloadMsg = String(parsedJson?.msg || parsedJson?.error || parsedJson?.resMsg || '');
    if (/unsupported\s*uri/i.test(payloadMsg)) {
      return {
        kind: 'UNSUPPORTED_URI',
        valid: true,
        eid: /^\d+$/.test(prefix) ? Number(prefix) : null,
        pipeUri: null,
        oriUri: parsedJson?.oriUri ? String(parsedJson.oriUri) : null,
        isUnsupportedUri: true,
        payload: parsedJson,
        diagnosticSummary: `Server returned unsupported uri in JSON payload: ${payloadMsg}`,
        byteLength
      };
    }

    // Case A: Unprefixed JSON object (`braceIdx === 0`, `prefix === ""`)
    // Critical fix: In JS, `Number("") === 0`, which previously triggered `eid === 0` (END_ROOM)!
    if (prefix === '') {
      const inferredEid = typeof parsedJson.eid === 'number' && Number.isFinite(parsedJson.eid)
        ? parsedJson.eid
        : (typeof parsedJson.uri === 'number' && Number.isFinite(parsedJson.uri) ? parsedJson.uri : null);
      const oriUri = parsedJson.oriUri !== undefined ? String(parsedJson.oriUri) : null;
      return {
        kind: 'UNPREFIXED_JSON',
        valid: true,
        eid: inferredEid,
        pipeUri: null,
        oriUri,
        isUnsupportedUri: false,
        payload: parsedJson,
        diagnosticSummary: `Parsed unprefixed JSON frame (inferred eid=${inferredEid ?? 'none'})`,
        byteLength
      };
    }

    // Case B: Pure decimal integer prefix (`^\d+$`)
    if (/^\d+$/.test(prefix)) {
      const eid = Number(prefix);
      if (!Number.isSafeInteger(eid)) {
        return {
          kind: 'MALFORMED_FRAME',
          valid: false,
          eid: null,
          pipeUri: null,
          oriUri: null,
          isUnsupportedUri: false,
          payload: parsedJson,
          diagnosticSummary: `Integer prefix overflow: "${prefix}"`,
          byteLength
        };
      }
      const oriUri = parsedJson.oriUri !== undefined ? String(parsedJson.oriUri) : null;
      return {
        kind: 'TEXT_PREFIXED_JSON',
        valid: true,
        eid,
        pipeUri: null,
        oriUri,
        isUnsupportedUri: false,
        payload: parsedJson,
        diagnosticSummary: `Parsed WebSocket frame eid=${eid}${oriUri ? ` (oriUri=${oriUri})` : ''}`,
        byteLength
      };
    }

    // Case C: Pipe-delimited prefix (`serviceId|typeId{...}`)
    if (/^\d+\|\d+$/.test(prefix)) {
      const numericUri = Number(this.toUri(prefix));
      const oriUri = parsedJson.oriUri !== undefined ? String(parsedJson.oriUri) : null;
      return {
        kind: 'TEXT_PREFIXED_JSON',
        valid: true,
        eid: numericUri,
        pipeUri: prefix,
        oriUri,
        isUnsupportedUri: false,
        payload: parsedJson,
        diagnosticSummary: `Parsed pipe-prefixed frame ${prefix} -> eid=${numericUri}`,
        byteLength
      };
    }

    // Case D: Non-numeric prefix before `{` (previously caused `eid = NaN`!)
    return {
      kind: 'MALFORMED_FRAME',
      valid: false,
      eid: null, // Explicitly null instead of NaN
      pipeUri: null,
      oriUri: parsedJson?.oriUri ? String(parsedJson.oriUri) : null,
      isUnsupportedUri: false,
      payload: parsedJson,
      diagnosticSummary: `Non-numeric frame prefix "${prefix.slice(0, 40)}" rejected (prevented eid=NaN)`,
      byteLength
    };
  }

  // ==========================================================================
  // Binary YYProto Dispatch & Class Unmarshallers (Sections 4 & 8)
  // ==========================================================================

  public static decodeBinaryByUri(uri: number, body: Buffer): any {
    switch (uri) {
      case 479727:
        return this.unmarshallRoomLotteryGetActListReq(body);
      case 479983:
        return this.unmarshallRoomLotteryGetActListRes(body);
      case 570863:
        return this.unmarshallGetRoomLotteryReq(body);
      case 571119:
        return this.unmarshallGetRoomLotteryRes(body);
      case 336111:
        return this.unmarshallRoomLotteryGetRafflePopupReq(body);
      case 336367:
        return this.unmarshallRoomLotteryGetRafflePopupRes(body);
      case 336623:
        return this.unmarshallRoomLotteryFinishCondReq(body);
      case 336879:
        return this.unmarshallRoomLotteryFinishCondRes(body);
      case 335855:
        return this.unmarshallRoomLotteryStartNotify(body);
      case 337135:
        return this.unmarshallRoomLotteryPrizeNotify(body);
      case 481007:
        return this.unmarshallQryPlayCenterCfgV6Req(body);
      case 481263:
        return this.unmarshallQryPlayCenterCfgV6Res(body);
      case 512279:
        return this.unmarshallPrepareLoginLinkd(body);
      case 512535:
        return this.unmarshallPrepareLoginLinkdRes(body);
      case 512791:
        return this.unmarshallLoginLinkd(body);
      case 513047:
        return this.unmarshallLoginLinkdRes(body);
      default:
        return { uri, rawHex: body.toString('hex') };
    }
  }

  public static mapActMemberCondLabel(cond: number): string {
    // Matches RoomLotteryActMember.z() in RoomLotteryActMember.java lines 91-127
    if (cond === 1) return 'Send Gift';
    if (cond === 2) return 'Say the password';
    if (cond === 3) return 'Share the room';
    return `Condition ${cond}`;
  }

  // 1. PCS_RoomLotteryGetActListReq (URI 479727)
  public static marshallRoomLotteryGetActListReq(req: Omit<DecodedPCS_RoomLotteryGetActListReq, 'uri'>): Buffer {
    return new YYProtoWriter()
      .writeInt32(req.seqId)
      .writeInt32(req.anchorUid)
      .writeInt32(req.version ?? 2)
      .toFramedPacket(479727);
  }

  public static unmarshallRoomLotteryGetActListReq(body: Buffer): DecodedPCS_RoomLotteryGetActListReq {
    const r = new YYProtoReader(body);
    return {
      uri: 479727,
      seqId: r.readInt32(),
      anchorUid: r.readInt32(),
      version: r.readInt32()
    };
  }

  // 2. PCS_RoomLotteryGetActListRes (URI 479983) & RoomLotteryActMember
  public static marshallRoomLotteryGetActListRes(res: Omit<DecodedPCS_RoomLotteryGetActListRes, 'uri'>): Buffer {
    const w = new YYProtoWriter()
      .writeInt32(res.seqId)
      .writeInt32(res.resCode)
      .writeShortString(res.webUrl)
      .writeInt32(res.userInBlackList)
      .writeInt32(res.anchorInBlackWhiteList)
      .writeInt32(res.actList.length);

    for (const m of res.actList) {
      w.writeShortString(m.anchorIcon)
        .writeInt32(m.anchorUid)
        .writeShortString(m.anchorName)
        .writeInt64(m.roomId)
        .writeInt32(m.cond)
        .writeInt32(m.prizeType)
        .writeInt32(m.prizeNum);
    }
    w.writeInt32(res.buttonVisible);
    return w.toFramedPacket(479983);
  }

  public static unmarshallRoomLotteryGetActListRes(body: Buffer): DecodedPCS_RoomLotteryGetActListRes {
    const r = new YYProtoReader(body);
    const seqId = r.readInt32();
    const resCode = r.readInt32();
    const webUrl = r.readShortString();
    const userInBlackList = r.readInt32();
    const anchorInBlackWhiteList = r.readInt32();
    const count = r.readInt32();
    const actList: DecodedRoomLotteryActMember[] = [];
    for (let i = 0; i < count; i++) {
      const anchorIcon = r.readShortString();
      const anchorUid = r.readInt32();
      const anchorName = r.readShortString();
      const roomId = r.readInt64String();
      const cond = r.readInt32();
      const prizeType = r.readInt32();
      const prizeNum = r.readInt32();
      actList.push({
        anchorIcon,
        anchorUid,
        anchorName,
        roomId,
        cond,
        condLabel: this.mapActMemberCondLabel(cond),
        prizeType,
        prizeNum
      });
    }
    const buttonVisible = r.readInt32();
    return {
      uri: 479983,
      seqId,
      resCode,
      webUrl,
      userInBlackList,
      anchorInBlackWhiteList,
      actList,
      buttonVisible
    };
  }

  // 3. PCS_GetRoomLotteryReq (URI 570863) & PCS_GetRoomLotteryRes (URI 571119)
  public static marshallGetRoomLotteryReq(req: Omit<DecodedPCS_GetRoomLotteryReq, 'uri'>): Buffer {
    return new YYProtoWriter()
      .writeInt32(req.seqId)
      .writeInt32(req.anchorUid)
      .writeInt64(req.roomId)
      .writeShortString(req.actId)
      .toFramedPacket(570863);
  }

  public static unmarshallGetRoomLotteryReq(body: Buffer): DecodedPCS_GetRoomLotteryReq {
    const r = new YYProtoReader(body);
    return {
      uri: 570863,
      seqId: r.readInt32(),
      anchorUid: r.readInt32(),
      roomId: r.readInt64String(),
      actId: r.readShortString()
    };
  }

  public static marshallGetRoomLotteryRes(res: Omit<DecodedPCS_GetRoomLotteryRes, 'uri'>): Buffer {
    return new YYProtoWriter()
      .writeInt32(res.seqId)
      .writeInt32(res.resCode)
      .toFramedPacket(571119);
  }

  public static unmarshallGetRoomLotteryRes(body: Buffer): DecodedPCS_GetRoomLotteryRes {
    const r = new YYProtoReader(body);
    return {
      uri: 571119,
      seqId: r.readInt32(),
      resCode: r.readInt32()
    };
  }

  // 4. PCS_RoomLotteryGetRafflePopupReq (URI 336111) & Res (URI 336367)
  public static marshallRoomLotteryGetRafflePopupReq(req: Omit<DecodedPCS_RoomLotteryGetRafflePopupReq, 'uri'>): Buffer {
    return new YYProtoWriter()
      .writeInt32(req.seqId)
      .writeInt32(req.anchorUid)
      .writeInt64(req.roomId)
      .writeInt32(req.version ?? 2)
      .writeInt32(req.roomType ?? 0)
      .toFramedPacket(336111);
  }

  public static unmarshallRoomLotteryGetRafflePopupReq(body: Buffer): DecodedPCS_RoomLotteryGetRafflePopupReq {
    const r = new YYProtoReader(body);
    const seqId = r.readInt32();
    const anchorUid = r.readInt32();
    const roomId = r.readInt64String();
    const version = r.readInt32();
    const roomType = r.hasRemaining(4) ? r.readInt32() : 0;
    return {
      uri: 336111,
      seqId,
      anchorUid,
      roomId,
      version,
      roomType
    };
  }

  public static marshallRoomLotteryGetRafflePopupRes(res: Omit<DecodedPCS_RoomLotteryGetRafflePopupRes, 'uri'>): Buffer {
    const w = new YYProtoWriter()
      .writeInt32(res.seqId)
      .writeInt32(res.resCode)
      .writeInt32(res.cond)
      .writeInt32(res.giftId)
      .writeInt32(res.prize)
      .writeInt32(res.prizeNum)
      .writeInt32(res.prizePersonNum)
      .writeInt32(res.drawCountdown)
      .writeInt32(res.sponsor)
      .writeInt64(res.roomId)
      .writeShortString(res.nickName)
      .writeShortString(res.icon)
      .writeShortString(res.actId)
      .writeShortString(res.content)
      .writeShortString(res.selfDefinePrize);

    const entries = Object.entries(res.condFinish || {});
    w.writeInt32(entries.length);
    for (const [k, v] of entries) {
      w.writeShortString(k).writeByte(v);
    }

    w.writeInt32(res.meetCondNum)
      .writeInt32(res.refuseParticipateType)
      .writeInt32(res.isInBlackList)
      .writeShortString(res.link)
      .writeInt32(res.endLotteryCountdown)
      .writeInt32(res.joinType)
      .writeShortString(res.remindGetAwardUrl);

    return w.toFramedPacket(336367);
  }

  public static unmarshallRoomLotteryGetRafflePopupRes(body: Buffer): DecodedPCS_RoomLotteryGetRafflePopupRes {
    const r = new YYProtoReader(body);
    const seqId = r.readInt32();
    const resCode = r.readInt32();
    const cond = r.readInt32();
    const giftId = r.readInt32();
    const prize = r.readInt32();
    const prizeNum = r.readInt32();
    const prizePersonNum = r.readInt32();
    const drawCountdown = r.readInt32();
    const sponsor = r.readInt32();
    const roomId = r.readInt64String();
    const nickName = r.readShortString();
    const icon = r.readShortString();
    const actId = r.readShortString();
    const content = r.readShortString();
    const selfDefinePrize = r.readShortString();

    const mapCount = r.readInt32();
    const condFinish: Record<string, number> = {};
    for (let i = 0; i < mapCount; i++) {
      const k = r.readShortString();
      const v = r.readByte();
      condFinish[k] = v;
    }

    const meetCondNum = r.readInt32();
    const refuseParticipateType = r.hasRemaining(4) ? r.readInt32() : 0;
    const isInBlackList = r.hasRemaining(4) ? r.readInt32() : 0;
    let link = '';
    let endLotteryCountdown = 0;
    let joinType = 0;
    let remindGetAwardUrl = '';
    if (r.hasRemaining(2)) {
      link = r.readShortString();
      endLotteryCountdown = r.readInt32();
      joinType = r.readInt32();
      remindGetAwardUrl = r.readShortString();
    }

    return {
      uri: 336367,
      seqId,
      resCode,
      cond,
      giftId,
      prize,
      prizeNum,
      prizePersonNum,
      drawCountdown,
      sponsor,
      roomId,
      nickName,
      icon,
      actId,
      content,
      selfDefinePrize,
      condFinish,
      meetCondNum,
      refuseParticipateType,
      isInBlackList,
      link,
      endLotteryCountdown,
      joinType,
      remindGetAwardUrl
    };
  }

  // 5. PCS_RoomLotteryFinishCondReq (URI 336623) & Res (URI 336879)
  public static marshallRoomLotteryFinishCondReq(req: Omit<DecodedPCS_RoomLotteryFinishCondReq, 'uri'>): Buffer {
    return new YYProtoWriter()
      .writeInt32(req.seqId)
      .writeInt32(req.anchorUid)
      .writeInt64(req.roomId)
      .writeByte(req.shareRoom)
      .writeShortString(req.content)
      .writeShortString(req.actId)
      .toFramedPacket(336623);
  }

  public static unmarshallRoomLotteryFinishCondReq(body: Buffer): DecodedPCS_RoomLotteryFinishCondReq {
    const r = new YYProtoReader(body);
    return {
      uri: 336623,
      seqId: r.readInt32(),
      anchorUid: r.readInt32(),
      roomId: r.readInt64String(),
      shareRoom: r.readByte(),
      content: r.readShortString(),
      actId: r.readShortString()
    };
  }

  public static marshallRoomLotteryFinishCondRes(res: Omit<DecodedPCS_RoomLotteryFinishCondRes, 'uri'>): Buffer {
    return new YYProtoWriter()
      .writeInt32(res.seqId)
      .writeInt32(res.resCode)
      .writeShortString(res.actId)
      .toFramedPacket(336879);
  }

  public static unmarshallRoomLotteryFinishCondRes(body: Buffer): DecodedPCS_RoomLotteryFinishCondRes {
    const r = new YYProtoReader(body);
    return {
      uri: 336879,
      seqId: r.readInt32(),
      resCode: r.readInt32(),
      actId: r.readShortString()
    };
  }

  // 6. PSC_RoomLotteryStartNotify (URI 335855) & PSC_RoomLotteryPrizeNotify (URI 337135)
  public static marshallRoomLotteryStartNotify(nfy: Omit<DecodedPSC_RoomLotteryStartNotify, 'uri'>): Buffer {
    return new YYProtoWriter()
      .writeInt32(nfy.seqId)
      .writeInt32(nfy.drawCountdown)
      .writeInt64(nfy.roomId)
      .writeShortString(nfy.actId)
      .toFramedPacket(335855);
  }

  public static unmarshallRoomLotteryStartNotify(body: Buffer): DecodedPSC_RoomLotteryStartNotify {
    const r = new YYProtoReader(body);
    return {
      uri: 335855,
      seqId: r.readInt32(),
      drawCountdown: r.readInt32(),
      roomId: r.readInt64String(),
      actId: r.readShortString()
    };
  }

  public static marshallRoomLotteryPrizeNotify(nfy: Omit<DecodedPSC_RoomLotteryPrizeNotify, 'uri'>): Buffer {
    return new YYProtoWriter()
      .writeInt32(nfy.seqId)
      .writeByte(nfy.isWin)
      .writeInt32(nfy.prize)
      .writeInt32(nfy.prizeNum)
      .writeInt32(nfy.finishPeopleNum)
      .writeInt64(nfy.roomId)
      .writeShortString(nfy.selfDefinePrize)
      .writeShortString(nfy.link)
      .writeShortString(nfy.actId)
      .writeInt32(nfy.sponsorUid)
      .toFramedPacket(337135);
  }

  public static unmarshallRoomLotteryPrizeNotify(body: Buffer): DecodedPSC_RoomLotteryPrizeNotify {
    const r = new YYProtoReader(body);
    return {
      uri: 337135,
      seqId: r.readInt32(),
      isWin: r.readByte(),
      prize: r.readInt32(),
      prizeNum: r.readInt32(),
      finishPeopleNum: r.readInt32(),
      roomId: r.readInt64String(),
      selfDefinePrize: r.readShortString(),
      link: r.readShortString(),
      actId: r.readShortString(),
      sponsorUid: r.readInt32()
    };
  }

  // 7. PCS_QryPlayCenterCfgV6Req (URI 481007) & Res (URI 481263)
  public static marshallQryPlayCenterCfgV6Req(req: Omit<DecodedPCS_QryPlayCenterCfgV6Req, 'uri'>): Buffer {
    const w = new YYProtoWriter()
      .writeInt32(req.seqId)
      .writeInt32(req.uid)
      .writeInt32(req.roleType)
      .writeInt32(req.version ?? 33)
      .writeInt32(req.flag)
      .writeInt32(req.roomtype)
      .writeInt32(req.anchorUid)
      .writeByte(req.isPrivate)
      .writeShortString(req.cliVer)
      .writeByte(req.plat)
      .writeInt32(req.ABFlag)
      .writeInt32(req.clientVersion);

    const entries = Object.entries(req.others || {});
    w.writeInt32(entries.length);
    for (const [k, v] of entries) {
      w.writeShortString(k).writeShortString(v);
    }
    return w.toFramedPacket(481007);
  }

  public static unmarshallQryPlayCenterCfgV6Req(body: Buffer): DecodedPCS_QryPlayCenterCfgV6Req {
    const r = new YYProtoReader(body);
    const seqId = r.readInt32();
    const uid = r.readInt32();
    const roleType = r.readInt32();
    const version = r.readInt32();
    const flag = r.readInt32();
    const roomtype = r.readInt32();
    const anchorUid = r.readInt32();
    const isPrivate = r.readByte();
    const cliVer = r.readShortString();
    const plat = r.readByte();
    const ABFlag = r.readInt32();
    const clientVersion = r.readInt32();
    const mapCount = r.readInt32();
    const others: Record<string, string> = {};
    for (let i = 0; i < mapCount; i++) {
      const k = r.readShortString();
      const v = r.readShortString();
      others[k] = v;
    }
    return {
      uri: 481007,
      seqId,
      uid,
      roleType,
      version,
      flag,
      roomtype,
      anchorUid,
      isPrivate,
      cliVer,
      plat,
      ABFlag,
      clientVersion,
      others
    };
  }

  public static marshallQryPlayCenterCfgV6Res(res: Omit<DecodedPCS_QryPlayCenterCfgV6Res, 'uri'>): Buffer {
    const w = new YYProtoWriter()
      .writeInt32(res.seqId)
      .writeInt32(res.resCode)
      .writeInt32(res.entrance.length);

    for (const e of res.entrance) {
      w.writeShortString(e.showUrl)
        .writeShortString(e.linkUrl)
        .writeInt32(e.activityId)
        .writeShortString(e.comment)
        .writeInt32(e.webShowType)
        .writeShortString(e.deepLink)
        .writeInt32(e.gameId);
    }

    w.writeShortString(res.roomShowUrl)
      .writeShortString(res.roomLinkUrl)
      .writeInt32(res.playCenterIcons.length);
    for (const icon of res.playCenterIcons) {
      w.writeShortString(icon);
    }

    // bannerEntrance (empty list)
    w.writeInt32(0);
    w.writeShortString(res.introPageUrl);
    w.writeInt32(res.pkValidValue);

    const forceEntries = Object.entries(res.forceInsert || {});
    w.writeInt32(forceEntries.length);
    for (const [k, v] of forceEntries) {
      w.writeInt32(Number(k)).writeInt32(v);
    }

    const redEntries = Object.entries(res.redPointEndTimestamp || {});
    w.writeInt32(redEntries.length);
    for (const [k, v] of redEntries) {
      w.writeInt32(Number(k)).writeInt32(v);
    }

    // newActIds, slideScreenData
    w.writeInt32(0);
    w.writeInt32(0);
    w.writeInt32(res.isFunkieShowPlayCenter ?? 1);
    // entrance2Tag
    w.writeInt32(0);
    // topActIds
    w.writeInt32(res.topActIds.length);
    for (const id of res.topActIds) {
      w.writeInt32(id);
    }
    // forceShowOutside, l, m
    w.writeInt32(0);
    w.writeInt32(0);
    w.writeInt32(0);

    return w.toFramedPacket(481263);
  }

  public static unmarshallQryPlayCenterCfgV6Res(body: Buffer): DecodedPCS_QryPlayCenterCfgV6Res {
    const r = new YYProtoReader(body);
    const seqId = r.readInt32();
    const resCode = r.readInt32();
    const entranceCount = r.readInt32();
    const entrance: DecodedEntranceInfoV6[] = [];
    for (let i = 0; i < entranceCount; i++) {
      entrance.push({
        showUrl: r.readShortString(),
        linkUrl: r.readShortString(),
        activityId: r.readInt32(),
        comment: r.readShortString(),
        webShowType: r.readInt32(),
        deepLink: r.readShortString(),
        gameId: r.readInt32()
      });
    }
    const roomShowUrl = r.readShortString();
    const roomLinkUrl = r.readShortString();
    const iconCount = r.readInt32();
    const playCenterIcons: string[] = [];
    for (let i = 0; i < iconCount; i++) {
      playCenterIcons.push(r.readShortString());
    }
    // Skip bannerEntrance if empty (or read count)
    const bannerCount = r.readInt32();
    for (let i = 0; i < bannerCount; i++) {
      // BannerEntranceInfoV2 has showUrl, linkUrl, activityId, comment, webShowType, deepLink
      r.readShortString();
      r.readShortString();
      r.readInt32();
      r.readShortString();
      r.readInt32();
      r.readShortString();
    }
    const introPageUrl = r.readShortString();
    const pkValidValue = r.readInt32();

    const forceInsert: Record<number, number> = {};
    const forceCount = r.readInt32();
    for (let i = 0; i < forceCount; i++) {
      const k = r.readInt32();
      const v = r.readInt32();
      forceInsert[k] = v;
    }

    const redPointEndTimestamp: Record<number, number> = {};
    if (r.hasRemaining(4)) {
      const redCount = r.readInt32();
      for (let i = 0; i < redCount; i++) {
        const k = r.readInt32();
        const v = r.readInt32();
        redPointEndTimestamp[k] = v;
      }
    }

    return {
      uri: 481263,
      seqId,
      resCode,
      entrance,
      roomShowUrl,
      roomLinkUrl,
      playCenterIcons,
      introPageUrl,
      pkValidValue,
      forceInsert,
      redPointEndTimestamp,
      isFunkieShowPlayCenter: 1,
      topActIds: []
    };
  }

  /**
   * Builds a `DecodedWebGameData` model matching `sg.bigo.live.protocol.room.playcenter.WebGameData`
   */
  public static buildWebGameData(height: number, iconUrl: string, gameUrl: string, activityName: string): DecodedWebGameData {
    const sep = gameUrl.includes('?') ? '&' : '?';
    return {
      height,
      iconUrl,
      gameUrl,
      activityName,
      fullScreenUrl: gameUrl ? `${gameUrl}${sep}isFullScreenGame=true` : '',
      floatGameUrl: gameUrl ? `${gameUrl}${sep}isFloatGame=true` : ''
    };
  }

  // ==========================================================================
  // 8. Linkd Handshake Binary Marshallers (`sg.bigo.sdk.network.proto.linkd`)
  // ==========================================================================

  public static marshallPrepareLoginLinkd(req: Omit<DecodedPCS_PrepareLoginLinkd, 'uri'>): Buffer {
    const w = new YYProtoWriter()
      .writeInt32(req.uid)
      .writeByteArray16(req.cookie)
      .writeShortString(req.secret)
      .writeShortString(req.userName)
      .writeShortString(req.deviceId)
      .writeInt32(req.userFlag)
      .writeInt16(req.status)
      .writeInt16(0) // reserved short 0 in PCS_PrepareLoginLinkd.marshall
      .writeInt32(req.sdkVersion)
      .writeByte(0)  // reserved byte 0
      .writeInt32(0) // reserved int 0
      .writeInt16(req.lang)
      .writeByte(0)  // reserved byte 0
      .writeInt16(req.clientVersionCode)
      .writeByte(req.clientType)
      .writeInt16(req.clientOsVer)
      .writeInt32(req.clientIp)
      .writeInt16(req.proxySwitch)
      .writeInt32(req.proxyTimestamp)
      .writeShortString(req.mcc)
      .writeShortString(req.mnc)
      .writeShortString(req.countryCode)
      .writeByteArray16(req.securityPacket)
      .writeInt32(req.uuid);

    const entries = Object.entries(req.others || {});
    w.writeInt32(entries.length);
    for (const [k, v] of entries) {
      w.writeShortString(k).writeShortString(v);
    }
    return w.toFramedPacket(512279);
  }

  public static unmarshallPrepareLoginLinkd(body: Buffer): DecodedPCS_PrepareLoginLinkd {
    const r = new YYProtoReader(body);
    const uid = r.readInt32();
    const cookie = r.readByteArray16();
    const secret = r.readShortString();
    const userName = r.readShortString();
    const deviceId = r.readShortString();
    const userFlag = r.readInt32();
    const status = r.readInt16();
    r.readInt16(); // reserved short 0
    const sdkVersion = r.readInt32();
    r.readByte();  // reserved byte 0
    r.readInt32(); // reserved int 0
    const lang = r.readInt16();
    r.readByte();  // reserved byte 0
    const clientVersionCode = r.readInt16();
    const clientType = r.readByte();
    const clientOsVer = r.readInt16();
    const clientIp = r.readInt32();
    const proxySwitch = r.readInt16();
    const proxyTimestamp = r.readInt32();
    const mcc = r.readShortString();
    const mnc = r.readShortString();
    const countryCode = r.readShortString();
    const securityPacket = r.readByteArray16();
    const uuid = r.readInt32();
    const mapCount = r.readInt32();
    const others: Record<string, string> = {};
    for (let i = 0; i < mapCount; i++) {
      const k = r.readShortString();
      const v = r.readShortString();
      others[k] = v;
    }
    return {
      uri: 512279,
      uid,
      cookie,
      secret,
      userName,
      deviceId,
      userFlag,
      status,
      sdkVersion,
      lang,
      clientVersionCode,
      clientType,
      clientOsVer,
      clientIp,
      proxySwitch,
      proxyTimestamp,
      mcc,
      mnc,
      countryCode,
      securityPacket,
      uuid,
      others
    };
  }

  public static marshallPrepareLoginLinkdRes(res: Omit<DecodedPCS_PrepareLoginLinkdRes, 'uri'>): Buffer {
    const w = new YYProtoWriter()
      .writeInt32(res.uid)
      .writeInt32(res.res)
      .writeInt32(res.clientIp)
      .writeInt32(res.w)
      .writeInt32(res.v);

    const entries = Object.entries(res.extInfo || {});
    w.writeInt32(entries.length);
    for (const [k, v] of entries) {
      w.writeShortString(k).writeShortString(v);
    }
    return w.toFramedPacket(512535);
  }

  public static unmarshallPrepareLoginLinkdRes(body: Buffer): DecodedPCS_PrepareLoginLinkdRes {
    const r = new YYProtoReader(body);
    const uid = r.readInt32();
    const res = r.readInt32();
    let clientIp = 0;
    let w = 0;
    let v = 0;
    const extInfo: Record<string, string> = {};
    if (r.hasRemaining(4)) clientIp = r.readInt32();
    if (r.hasRemaining(4)) w = r.readInt32();
    if (r.hasRemaining(4)) v = r.readInt32();
    if (r.hasRemaining(4)) {
      const mapCount = r.readInt32();
      for (let i = 0; i < mapCount; i++) {
        const k = r.readShortString();
        const val = r.readShortString();
        extInfo[k] = val;
      }
    }
    return {
      uri: 512535,
      uid,
      res,
      clientIp,
      w,
      v,
      extInfo
    };
  }

  public static marshallLoginLinkd(req: Omit<DecodedPCS_LoginLinkd, 'uri'>): Buffer {
    return new YYProtoWriter()
      .writeShortString(req.z)
      .toFramedPacket(512791);
  }

  public static unmarshallLoginLinkd(body: Buffer): DecodedPCS_LoginLinkd {
    const r = new YYProtoReader(body);
    return {
      uri: 512791,
      z: r.readShortString()
    };
  }

  public static marshallLoginLinkdRes(res: Omit<DecodedPCS_LoginLinkdRes, 'uri'>): Buffer {
    return new YYProtoWriter()
      .writeInt32(res.res)
      .toFramedPacket(513047);
  }

  public static unmarshallLoginLinkdRes(body: Buffer): DecodedPCS_LoginLinkdRes {
    const r = new YYProtoReader(body);
    return {
      uri: 513047,
      res: r.readInt32()
    };
  }
}
