"""Compile real main-thread key resolution; invalid scope must never mean native."""
import subprocess
import tempfile
import unittest
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]


class WorkletKey(unittest.TestCase):
    def test_scope_policy_and_crypto_faults(self):
        source=(ROOT/'additions/cloakcfg/CloakfoxAudioWorkletKey.hpp').read_text()
        helper=source[source.index('inline CloakfoxAudioWorklet::Mask AudioWorkletMaskForDocument('):source.index('}  // namespace CloakfoxSiteSeed')]
        code=r'''
#include "CloakfoxAudioWorkletMask.hpp"
#include "CloakfoxSiteSeedCore.hpp"
#include "json.hpp"
#include <vector>
#include <cassert>
int fault=0;bool enabled=true,exception=false;
const int SEC_OID_SHA256=1;
bool NS_FAILED(int x){return x!=0;}
using nsAutoString=std::string;
struct NS_ConvertUTF16toUTF8 {std::string value;NS_ConvertUTF16toUTF8(std::string s):value(s){}const char* get(){return value.c_str();}};
template<class T>struct nsTArray:std::vector<T>{size_t Length(){return this->size();}};
struct nsICookieJarSettings {std::string site="(http,one.test)",privateKey;int GetPartitionKey(std::string& out){out=site;return fault==5;}};
namespace mozilla {
struct StaticPrefs {static bool cloakfox_enabled(){return enabled;}};
struct Span {const uint8_t* data;size_t length;Span(const uint8_t* p,size_t n):data(p),length(n){}};
struct HMAC {
 uint64_t hash=123456789;
 int Begin(int,Span s){if(fault==1)return 1;return Update(s.data,s.length);}
 int Update(const uint8_t* p,size_t n){if(fault==2)return 1;for(size_t i=0;i<n;++i)hash=(hash^p[i])*UINT64_C(1099511628211);return 0;}
 int End(nsTArray<uint8_t>& out){out.resize(fault==4?31:32);for(size_t i=0;i<out.size();++i)out[i]=(hash>>(8*(i%8)));return fault==3;}
};
namespace dom {
struct Attr {uint32_t mUserContextId=1;};
struct Principal {bool system=false;Attr attrs;bool IsSystemPrincipal(){return system;}Attr& OriginAttributesRef(){return attrs;}};
struct Document {Principal principal;nsICookieJarSettings settings;Principal* NodePrincipal(){return &principal;}nsICookieJarSettings* CookieJarSettings(){return &settings;}};
}}
nlohmann::json cfg={{"audio:seed",17u},{"fingerprint:secret",std::string(43,'a')+"="}};
namespace CloakfoxSiteSeed {
nlohmann::json ExactConfig(uint32_t){return cfg;}
bool PolicyAllows(const nlohmann::json&,const char*,nsICookieJarSettings*){return !exception;}
std::string ScopedMessage(const std::string& m,nsICookieJarSettings* s){return ScopeMessage(m,s->privateKey);}
''' + helper + r'''
}
std::array<float,128> view(const CloakfoxAudioWorklet::Mask& m){std::array<float,128> a;a.fill(.5);m.Protect(a.data(),a.size(),0,0,0);return a;}
bool zero(const CloakfoxAudioWorklet::Mask& m){auto a=view(m);return std::all_of(a.begin(),a.end(),[](float x){return x==0;});}
bool native(const CloakfoxAudioWorklet::Mask& m){auto a=view(m);return std::all_of(a.begin(),a.end(),[](float x){return x==.5;});}
int main(){using namespace CloakfoxSiteSeed;mozilla::dom::Document doc;
 auto first=AudioWorkletMaskForDocument(&doc);assert(!zero(first)&&!native(first));assert(view(first)==view(AudioWorkletMaskForDocument(&doc)));
 doc.principal.attrs.mUserContextId=2;assert(view(first)!=view(AudioWorkletMaskForDocument(&doc)));doc.principal.attrs.mUserContextId=1;
 doc.settings.site="(http,two.test)";assert(view(first)!=view(AudioWorkletMaskForDocument(&doc)));doc.settings.site="(http,one.test)";
 doc.settings.privateKey="{11111111-2222-4333-8444-555555555555}";auto privateOne=AudioWorkletMaskForDocument(&doc);assert(view(first)!=view(privateOne));
 doc.settings.privateKey="{21111111-2222-4333-8444-555555555555}";assert(view(privateOne)!=view(AudioWorkletMaskForDocument(&doc)));doc.settings.privateKey.clear();assert(view(first)==view(AudioWorkletMaskForDocument(&doc)));
 for(fault=1;fault<=5;++fault)assert(zero(AudioWorkletMaskForDocument(&doc)));fault=0;
 cfg["fingerprint:secret"]="bad";assert(zero(AudioWorkletMaskForDocument(&doc)));
 exception=true;assert(native(AudioWorkletMaskForDocument(&doc)));exception=false;
 enabled=false;assert(native(AudioWorkletMaskForDocument(nullptr)));enabled=true;
 doc.principal.system=true;assert(native(AudioWorkletMaskForDocument(&doc)));doc.principal.system=false;
 assert(zero(AudioWorkletMaskForDocument(nullptr)));
 cfg["audio:seed"]=0u;assert(native(AudioWorkletMaskForDocument(&doc)));
 cfg["audio:seed"]=-1;assert(zero(AudioWorkletMaskForDocument(&doc)));
 cfg.erase("audio:seed");assert(zero(AudioWorkletMaskForDocument(&doc)));
}
'''
        with tempfile.TemporaryDirectory(prefix='worklet-key-unit-') as tmp:
            p=Path(tmp);(p/'test.cpp').write_text(code)
            build=subprocess.run(['clang++','-O2','-std=c++17','-I',str(ROOT/'additions/cloakcfg'),str(p/'test.cpp'),'-o',str(p/'test')],capture_output=True,text=True)
            self.assertEqual(build.returncode,0,build.stderr)
            run=subprocess.run([str(p/'test')],capture_output=True,text=True,timeout=10)
            self.assertEqual(run.returncode,0,run.stderr)


if __name__=='__main__':unittest.main()
