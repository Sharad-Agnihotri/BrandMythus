"""Background jobs with a replayable event log, streamed to the browser as Server-Sent Events.
A client can reconnect with ?from=N and miss nothing."""
import asyncio
import json
import time
import traceback
import uuid

JOBS: dict[str, "Job"] = {}


class Job:
    def __init__(self):
        self.id = uuid.uuid4().hex[:12]
        self.events: list[dict] = []
        self.done = False
        self.created = time.time()
        self._cond = asyncio.Condition()

    async def emit(self, kind: str, data: dict) -> None:
        async with self._cond:
            self.events.append({"i": len(self.events), "type": kind, "data": data, "t": round(time.time() - self.created, 2)})
            self._cond.notify_all()

    async def finish(self) -> None:
        async with self._cond:
            self.done = True
            self._cond.notify_all()

    async def stream(self, start: int = 0):
        i = start
        while True:
            async with self._cond:
                while i >= len(self.events) and not self.done:
                    try:
                        await asyncio.wait_for(self._cond.wait(), timeout=15)
                    except asyncio.TimeoutError:
                        break
                batch = self.events[i:]
                finished = self.done
            if not batch and not finished:
                yield ": keepalive\n\n"
                continue
            for e in batch:
                yield f"id: {e['i']}\nevent: {e['type']}\ndata: {json.dumps(e['data'], ensure_ascii=False)}\n\n"
            i += len(batch)
            if finished and i >= len(self.events):
                yield "event: end\ndata: {}\n\n"
                return


def cancel(job_id: str) -> bool:
    job = JOBS.get(job_id)
    if not job or job.done:
        return False
    job.task.cancel()
    return True


class Busy(Exception):
    """Something the client should be told plainly (the free AI is at its limit), not a crash."""


def start(coro_factory) -> Job:
    job = Job()
    JOBS[job.id] = job

    async def runner():
        try:
            await coro_factory(job.emit)
        except asyncio.CancelledError:
            await job.emit("cancelled", {})
        except Busy as e:
            await job.emit("error", {"msg": str(e)})
        except Exception:
            traceback.print_exc()
            await job.emit("error", {"msg": "Something went wrong on our side. Your answers are safe - please try again in a minute."})
        finally:
            await job.finish()

    job.task = asyncio.create_task(runner())
    # forget jobs older than an hour
    for k in [k for k, j in JOBS.items() if j.done and time.time() - j.created > 3600]:
        JOBS.pop(k, None)
    return job
