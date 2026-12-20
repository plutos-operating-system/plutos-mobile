import { RoomSocket } from "../../src/link/room";

/** A WebSocket that does only what it's told. */
class Line {
  static last: Line;
  binaryType = "";
  onopen: (() => void) | null = null;
  onmessage: ((e: { data: unknown }) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(readonly url: string) {
    Line.last = this;
  }
  send() {}
  close() {}
}

// The relay keeps a phone's line open when its computer goes. Its word for that is a hint, not proof.
it("passes on that the other side left, until the line is closed", async () => {
  const opening = RoomSocket.open("wss://relay.example", new Uint8Array(16), { WS: Line as unknown as typeof WebSocket });
  const line = Line.last;
  line.onopen!();
  const sock = await opening;
  const got = jest.fn();
  const left = jest.fn();
  const closed = jest.fn();
  sock.listen(got, closed, left);
  line.onmessage!({ data: "peer-joined" });
  expect(left).not.toHaveBeenCalled();
  line.onmessage!({ data: "peer-left" });
  expect(left).toHaveBeenCalledTimes(1);
  sock.close();
  line.onmessage!({ data: "peer-left" });
  expect(left).toHaveBeenCalledTimes(1);
  expect(got).not.toHaveBeenCalled();
  expect(closed).not.toHaveBeenCalled();
});
