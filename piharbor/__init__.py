"""PiHarbor - find, SSH, VNC and manage your Raspberry Pi."""
import warnings

# asyncssh still references DSA; newer `cryptography` warns about it on import. Harmless noise.
warnings.filterwarnings("ignore", message=".*DSA.*", module=r"asyncssh(\..*)?$")
warnings.filterwarnings("ignore", message=".*DSA is deprecated.*")

__version__ = "0.1.0"
