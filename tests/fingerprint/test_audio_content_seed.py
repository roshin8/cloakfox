"""Compile the production content-binding helper with controllable crypto faults."""
import subprocess
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]


class AudioContentSeed(unittest.TestCase):
    def test_binding_cache_policy_and_crypto_failures(self):
        source = (ROOT / 'additions/cloakcfg/CloakfoxSiteSeed.hpp').read_text()
        begin = source.index('inline std::optional<uint32_t> AudioForContent(')
        end = source.index('} // namespace CloakfoxSiteSeed', begin)
        helper = source[begin:end]
        code = r'''
#include "json.hpp"
#include <algorithm>
#include <cstdint>
#include <optional>
#include <string>
#include <vector>
#include <cassert>
int failure=0, hashes=0, derivations=0;
uint32_t base=17;
bool enabled=true, exception=false;
namespace mozilla {struct StaticPrefs {static bool cloakfox_enabled(){return enabled;}};}
constexpr int SEC_OID_SHA256=1;
bool NS_FAILED(int status){return status!=0;}
template<class T>struct nsTArray:std::vector<T>{size_t Length()const{return this->size();}};
struct nsICookieJarSettings{};
namespace mozilla {
struct Digest {
 uint32_t hash=2166136261u;
 int Begin(int){++hashes;return failure==1;}
 int Update(const unsigned char* data,uint32_t length){if(failure==2)return 1;for(uint32_t i=0;i<length;++i)hash=(hash^data[i])*16777619u;return 0;}
 int End(nsTArray<uint8_t>& out){out.resize(failure==4?31:32);for(size_t i=0;i<out.size();++i)out[i]=hash>>(8*(i%4));return failure==3;}
};
namespace dom {
struct Principal {bool system=false;bool IsSystemPrincipal(){return system;}};
struct Document {Principal principal;Principal* NodePrincipal(){return &principal;}nsICookieJarSettings settings;nsICookieJarSettings* CookieJarSettings(){return &settings;}};
struct Worker {nsICookieJarSettings* CookieJarSettings(){return nullptr;}};
Worker* GetCurrentThreadWorkerPrivate(){return nullptr;}
}}
bool NS_IsMainThread(){return true;}
namespace CloakfoxSiteSeed {
uint32_t ForContext(uint32_t,const char*,mozilla::dom::Document*){return failure==6?0:base;}
nlohmann::json ExactConfig(uint32_t){return {{"audio:seed",base}};}
bool PolicyAllows(const nlohmann::json&,const char*,nsICookieJarSettings*){return !exception;}
uint32_t Derive(uint32_t owner,const char*,nsICookieJarSettings*,const char*,const std::string& key){++derivations;if(failure==5||failure==6)return 0;uint32_t h=owner+1;for(unsigned char c:key)h=(h^c)*16777619u;return h?h:1;}
''' + helper + r'''
}
int main(){using namespace CloakfoxSiteSeed;mozilla::dom::Document doc;
 float a[]={.25f,.5f,1},b[]={.25f,.5f,-1};std::string cache;
 auto first=AudioForContent(0,&doc,a,sizeof(a),"buffer-f32",&cache);
 assert(first&&*first&&hashes==1&&derivations==1&&!cache.empty());
 assert(AudioForContent(0,&doc,a,sizeof(a),"buffer-f32",&cache)==first&&hashes==1&&derivations==2);
 assert(AudioForContent(0,&doc,b,sizeof(b),"buffer-f32")!=first);
 assert(AudioForContent(1,&doc,a,sizeof(a),"buffer-f32",&cache)!=first);
 assert(AudioForContent(0,&doc,a,sizeof(a),"analyser-f32")!=first);
 for(failure=1;failure<=6;++failure)assert(!AudioForContent(0,&doc,a,sizeof(a),"buffer-f32"));
 failure=0;assert(!AudioForContent(0,&doc,nullptr,16,"buffer-f32"));
 exception=true;assert(AudioForContent(0,&doc,a,sizeof(a),"buffer-f32")==0);exception=false;
 doc.principal.system=true;assert(AudioForContent(0,&doc,a,sizeof(a),"buffer-f32")==0);doc.principal.system=false;
 enabled=false;assert(AudioForContent(0,nullptr,a,sizeof(a),"buffer-f32")==0);enabled=true;
 assert(!AudioForContent(0,nullptr,a,sizeof(a),"buffer-f32"));
 base=0;int before=hashes;auto off=AudioForContent(0,&doc,a,sizeof(a),"buffer-f32");assert(off&&!*off&&hashes==before);
}
'''
        with tempfile.TemporaryDirectory(prefix='audio-content-seed-') as tmp:
            root = Path(tmp)
            (root / 'test.cpp').write_text(code)
            build = subprocess.run(['clang++', '-std=c++17', '-I', str(ROOT / 'additions/cloakcfg'), str(root / 'test.cpp'), '-o', str(root / 'test')], capture_output=True, text=True)
            self.assertEqual(build.returncode, 0, build.stderr)
            run = subprocess.run([str(root / 'test')], capture_output=True, text=True, timeout=10)
            self.assertEqual(run.returncode, 0, run.stderr)


if __name__ == '__main__':
    unittest.main()
