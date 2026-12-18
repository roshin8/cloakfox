"""Exercise the production private-root IPC gate; no browser or API calls."""
from pathlib import Path
import subprocess
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[2]


class PrivateSessionIPC(unittest.TestCase):
    def test_private_root_requires_trusted_process_owner(self):
        marker = 'mozilla::ipc::IPCResult ContentParent::RecvCloakfoxPrivateSessionKey('
        native = ROOT / 'firefox-src/dom/ipc/ContentParent.cpp'
        source = native.read_text() if native.exists() else ''
        if marker not in source:
            # Fresh unit-test checkouts have no applied Gecko tree. Compile the
            # maintained production patch body, never a duplicated fixture.
            patch = (ROOT / 'patches/cloakfox-private-session-seeds.patch').read_text()
            source = '\n'.join(line[1:] for line in patch.splitlines()
                               if line.startswith('+') and not line.startswith('+++'))
        start = source.index(marker)
        end = source.index('\n}', start) + 2
        code = r'''
#include <cassert>
#include <cstdint>
#include <string>
struct nsCString:std::string {using std::string::operator=;void Truncate(){clear();}};
struct OriginAttributes {uint32_t mUserContextId=0,mPrivateBrowsingId=0;};
namespace mozilla::ipc {using IPCResult=int;}
int IPC_OK(){return 0;}
int roots=0;
struct nsRFPService {static nsCString CloakfoxPrivateSessionKey(const OriginAttributes&){++roots;nsCString s;s="private-root";return s;}};
struct RemoteType {
 OriginAttributes attrs;
 uint32_t UserContextId() const{return attrs.mUserContextId;}
 uint32_t PrivateBrowsingId() const{return attrs.mPrivateBrowsingId;}
 OriginAttributes GetOriginAttributes() const{return attrs;}
};
struct ContentParent {
 RemoteType owner;
 const RemoteType& GetRemoteType()const{return owner;}
 mozilla::ipc::IPCResult RecvCloakfoxPrivateSessionKey(const OriginAttributes&,nsCString*);
};
''' + source[start:end] + r'''
int main(){
 nsCString key; ContentParent normal{{{7,0}}},priv{{{7,1}}};
 normal.RecvCloakfoxPrivateSessionKey({7,1},&key);assert(key.empty()&&roots==0);
 priv.RecvCloakfoxPrivateSessionKey({8,1},&key);assert(key.empty()&&roots==0);
 priv.RecvCloakfoxPrivateSessionKey({7,0},&key);assert(key.empty()&&roots==0);
 priv.RecvCloakfoxPrivateSessionKey({7,2},&key);assert(key.empty()&&roots==0);
 priv.RecvCloakfoxPrivateSessionKey({7,1},&key);assert(key=="private-root"&&roots==1);
 normal.RecvCloakfoxPrivateSessionKey({7,1},&key);assert(key.empty()&&roots==1);
}
'''
        with tempfile.TemporaryDirectory(prefix='cloakfox-private-ipc-') as temp:
            p = Path(temp)
            (p / 'test.cpp').write_text(code)
            build = subprocess.run(['clang++', '-std=c++17', str(p/'test.cpp'), '-o', str(p/'test')],capture_output=True,text=True)
            self.assertEqual(build.returncode,0,build.stderr)
            run = subprocess.run([str(p/'test')],capture_output=True,text=True)
            self.assertEqual(run.returncode,0,run.stderr)

if __name__ == '__main__':
    unittest.main()
