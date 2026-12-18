# /// script
# requires-python = ">=3.10"
# dependencies = ["blinkvm==1.0.6"]
# ///
from blinkvm import Sandbox

path = "/home/user/title.txt"


def fork(source, label):
    (copy,) = source.fork(timeout=300)
    if isinstance(copy, BaseException):
        raise copy
    print(f"Fork {label} sandbox {copy.sandbox_id}")
    return copy


with Sandbox.create(timeout=300) as source:
    print(f"Source sandbox {source.sandbox_id}")
    source.files.write(path, "draft")
    snapshot = source.create_snapshot()
    try:
        print(f"Snapshot {snapshot.snapshot_id} saved")
        with fork(source, "A") as a, fork(source, "B") as b:
            print(f"Fork A starts with {a.files.read(path)}")
            print(f"Fork B starts with {b.files.read(path)}")
            a.files.write(path, "blue")
            b.files.write(path, "green")
            left, right = a.files.read(path), b.files.read(path)
            print(f"After edits: A = {left}, B = {right}, source = {source.files.read(path)}")

        source.files.write(path, "revised")
        print(f"Source now reads {source.files.read(path)}")
        with Sandbox.create(snapshot=snapshot.snapshot_id, timeout=300) as restored:
            print(f"Restored sandbox {restored.sandbox_id}")
            print(f"Restored snapshot reads {restored.files.read(path)}")
    finally:
        Sandbox.delete_snapshot(snapshot.snapshot_id)
