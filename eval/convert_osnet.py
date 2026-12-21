"""Re-save the published OSNet pickle as a plain tensor file, refusing any non-tensor global."""
import collections, pickle, types
import torch

OK = {("collections", "OrderedDict"), ("torch._utils", "_rebuild_tensor_v2"), ("torch._utils", "_rebuild_parameter")}
class Safe(pickle.Unpickler):
    def find_class(self, mod, name):
        if (mod, name) in OK or (mod == "torch" and name.endswith("Storage")):
            return super().find_class(mod, name)
        raise pickle.UnpicklingError(f"blocked {mod}.{name}")
mod = types.ModuleType("safe_pickle"); mod.Unpickler = Safe; mod.load = lambda f, **k: Safe(f, **k).load()
d = torch.load("weights/osnet_ain_msmt17.pth", map_location="cpu", pickle_module=mod, weights_only=False)
d = d.get("state_dict", d)
d = {k.removeprefix("module."): v for k, v in d.items() if "classifier" not in k}
torch.save(d, "weights/osnet_ain_msmt17_safe.pt"); print("tensors", len(d))
