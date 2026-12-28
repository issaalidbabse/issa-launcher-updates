#!/usr/bin/env python3
"""IssaLink pairing fix.

Root cause: under Sideloadly free re-signing the app may have no usable
Keychain access group. Upstream then (a) returns a nil uniqueId and
(b) cannot load a SecIdentity for the TLS client-certificate challenge,
so Sunshine accepts the PIN but the pairing handshake is declined.

Fix: persist client cert/key PEM in the app sandbox, build the TLS
identity from PEM via PKCS#12 import (no Keychain needed), fall back to
NSUserDefaults for uniqueId, and namespace Keychain labels to IssaLink.
"""
import re
import sys
from pathlib import Path

root = Path(sys.argv[1] if len(sys.argv) > 1 else "moonlight")


def patch(rel, fn):
    p = root / rel
    text = p.read_text()
    new = fn(text)
    if new == text:
        raise SystemExit(f"patch made no change: {rel}")
    p.write_text(new)
    print(f"patched {rel}")


def replace_method(text, signature_regex, new_method, name):
    # Replace from the method signature line to the matching closing brace
    # at column 0 that ends the method (methods here end with "\n}\n").
    m = re.search(signature_regex, text)
    if not m:
        raise SystemExit(f"method not found: {name}")
    end = text.find("\n}\n", m.start())
    if end == -1:
        raise SystemExit(f"method end not found: {name}")
    return text[: m.start()] + new_method + text[end + 3 :]


# ---- KeychainManager: namespace labels away from original Moonlight ----
def fix_keychain(text):
    text = text.replace(
        '@"com.moonlight-stream.Moonlight.client.key"',
        '@"com.issa.issalink.client.key"',
    ).replace(
        '@"com.moonlight-stream.Moonlight.client"',
        '@"com.issa.issalink.client"',
    ).replace(
        '@"com.moonlight-stream.Moonlight"',
        '@"com.issa.issalink"',
    )
    return text


patch("Limelight/Crypto/KeychainManager.m", fix_keychain)

# ---- IdManager: never return nil uniqueId ----
NEW_GET_UNIQUE_ID = r'''+ (NSString*) getUniqueId {
    static NSString* uniqueId = nil;
    @synchronized(self) {
        if (uniqueId != nil) {
            return uniqueId;
        }

        // IssaLink: Keychain may be unavailable under sideload re-signing.
        // A nil uniqueId breaks the Sunshine pairing handshake, so fall
        // back to NSUserDefaults instead of returning nil.
        NSUserDefaults* defaults = [NSUserDefaults standardUserDefaults];
        NSString* storedId = [defaults stringForKey:@"issaLinkUniqueId"];
        if (storedId.length > 0) {
            uniqueId = storedId;
            return uniqueId;
        }

        OSStatus status = errSecSuccess;
        NSString* kcUniqueId = [KeychainManager readUniqueId:&status];
        if (kcUniqueId.length > 0) {
            uniqueId = kcUniqueId;
            [defaults setObject:uniqueId forKey:@"issaLinkUniqueId"];
            return uniqueId;
        }

        NSString* generatedUniqueId = [IdManager generateUniqueId];
        [KeychainManager writeUniqueId:generatedUniqueId];
        [defaults setObject:generatedUniqueId forKey:@"issaLinkUniqueId"];
        Log(LOG_I, @"No UUID found. Generated new UUID: %@", generatedUniqueId);
        uniqueId = generatedUniqueId;
        return uniqueId;
    }
}
'''

patch(
    "Limelight/Crypto/IdManager.m",
    lambda t: replace_method(t, r"\+\s*\(NSString\*\)\s*getUniqueId\s*\{", NEW_GET_UNIQUE_ID, "getUniqueId"),
)

# ---- CryptoManager: sandbox persistence + PKCS12 identity ----
HELPERS = r'''
// IssaLink pairing fix helpers: sandbox persistence + PKCS#12 identity so
// pairing works even when Keychain is unavailable under sideload signing.
static NSString* IssaLinkSupportDir(void) {
    NSString* base = [NSSearchPathForDirectoriesInDomains(NSApplicationSupportDirectory, NSUserDomainMask, YES) firstObject];
    NSString* dir = [base stringByAppendingPathComponent:@"IssaLink"];
    [[NSFileManager defaultManager] createDirectoryAtPath:dir withIntermediateDirectories:YES attributes:nil error:nil];
    return dir;
}

static void IssaLinkSavePem(NSData* certPem, NSData* keyPem) {
    if (certPem.length == 0 || keyPem.length == 0) {
        return;
    }
    NSString* dir = IssaLinkSupportDir();
    [certPem writeToFile:[dir stringByAppendingPathComponent:@"client-cert.pem"] atomically:YES];
    NSString* keyPath = [dir stringByAppendingPathComponent:@"client-key.pem"];
    [keyPem writeToFile:keyPath atomically:YES];
    [[NSFileManager defaultManager] setAttributes:@{NSFilePosixPermissions: @0600}
                                     ofItemAtPath:keyPath error:nil];
}

static BOOL IssaLinkLoadPem(NSData** outCert, NSData** outKey) {
    NSString* dir = IssaLinkSupportDir();
    NSData* certPem = [NSData dataWithContentsOfFile:[dir stringByAppendingPathComponent:@"client-cert.pem"]];
    NSData* keyPem = [NSData dataWithContentsOfFile:[dir stringByAppendingPathComponent:@"client-key.pem"]];
    if (certPem.length == 0 || keyPem.length == 0) {
        return NO;
    }
    *outCert = certPem;
    *outKey = keyPem;
    return YES;
}

static SecIdentityRef IssaLinkIdentityFromPem(NSData* certPem, NSData* keyPem) {
    BIO* certBio = BIO_new_mem_buf(certPem.bytes, (int)certPem.length);
    X509* x509 = certBio != NULL ? PEM_read_bio_X509(certBio, NULL, NULL, NULL) : NULL;
    if (certBio != NULL) BIO_free(certBio);
    BIO* keyBio = BIO_new_mem_buf(keyPem.bytes, (int)keyPem.length);
    EVP_PKEY* pkey = keyBio != NULL ? PEM_read_bio_PrivateKey(keyBio, NULL, NULL, NULL) : NULL;
    if (keyBio != NULL) BIO_free(keyBio);
    if (x509 == NULL || pkey == NULL) {
        if (x509 != NULL) X509_free(x509);
        if (pkey != NULL) EVP_PKEY_free(pkey);
        return NULL;
    }
    const char* password = "issalink";
    PKCS12* p12 = PKCS12_create(password, "IssaLink", pkey, x509, NULL, 0, 0, 0, 0, 0);
    X509_free(x509);
    EVP_PKEY_free(pkey);
    if (p12 == NULL) {
        return NULL;
    }
    BIO* outBio = BIO_new(BIO_s_mem());
    int ok = outBio != NULL ? i2d_PKCS12_bio(outBio, p12) : 0;
    PKCS12_free(p12);
    if (ok <= 0) {
        if (outBio != NULL) BIO_free(outBio);
        return NULL;
    }
    BUF_MEM* mem = NULL;
    BIO_get_mem_ptr(outBio, &mem);
    NSData* p12Data = mem != NULL && mem->length > 0
        ? [NSData dataWithBytes:mem->data length:mem->length] : nil;
    BIO_free(outBio);
    if (p12Data == nil) {
        return NULL;
    }
    NSDictionary* options = @{(__bridge id)kSecImportExportPassphrase: @"issalink"};
    CFArrayRef items = NULL;
    OSStatus status = SecPKCS12Import((__bridge CFDataRef)p12Data,
                                      (__bridge CFDictionaryRef)options, &items);
    if (status != errSecSuccess || items == NULL || CFArrayGetCount(items) == 0) {
        Log(LOG_E, @"SecPKCS12Import failed: %d", (int)status);
        if (items != NULL) CFRelease(items);
        return NULL;
    }
    NSDictionary* item = (__bridge NSDictionary*)CFArrayGetValueAtIndex(items, 0);
    SecIdentityRef identity = (__bridge SecIdentityRef)item[(__bridge id)kSecImportItemIdentity];
    if (identity != NULL) {
        CFRetain(identity);
    }
    CFRelease(items);
    return identity;
}

'''

NEW_COPY_IDENTITY = r'''+ (SecIdentityRef) copyClientIdentity {
    @synchronized(self) {
        if (cert == nil || key == nil) {
            [CryptoManager generateKeyPairUsingSSL];
        }
        // IssaLink: build identity from PEM first; Keychain may be
        // unavailable or hold a stale identity under sideload signing.
        if (cert != nil && key != nil) {
            SecIdentityRef identity = IssaLinkIdentityFromPem(cert, key);
            if (identity != NULL) {
                return identity;
            }
        }
        OSStatus status = errSecSuccess;
        return [KeychainManager copyClientIdentity:&status];
    }
}
'''

NEW_GENERATE = r'''+ (void) generateKeyPairUsingSSL {
    @synchronized(self) {
        if (cert != nil && key != nil) {
            return;
        }

        // IssaLink: sandbox copy is authoritative so the paired
        // certificate stays identical across launches/reinstalls.
        NSData* savedCert = nil;
        NSData* savedKey = nil;
        if (IssaLinkLoadPem(&savedCert, &savedKey)) {
            cert = savedCert;
            key = savedKey;
            return;
        }

        OSStatus status = errSecSuccess;
        SecIdentityRef identity = [KeychainManager copyClientIdentity:&status];
        if (identity != NULL) {
            SecCertificateRef certRef = NULL;
            SecKeyRef keyRef = NULL;
            OSStatus certStatus = SecIdentityCopyCertificate(identity, &certRef);
            OSStatus keyStatus = SecIdentityCopyPrivateKey(identity, &keyRef);
            CFRelease(identity);

            NSData* certPem = (certStatus == errSecSuccess && certRef != NULL) ? [CryptoManager pemFromSecCertificate:certRef] : nil;
            NSData* keyPem = (keyStatus == errSecSuccess && keyRef != NULL) ? [CryptoManager pemFromSecKey:keyRef] : nil;

            if (certRef != NULL) {
                CFRelease(certRef);
            }
            if (keyRef != NULL) {
                CFRelease(keyRef);
            }

            if (certPem.length > 0 && keyPem.length > 0) {
                cert = certPem;
                key = keyPem;
                IssaLinkSavePem(cert, key);
                return;
            }
            Log(LOG_E, @"Failed to export client keypair from Keychain identity (cert=%d, key=%d); regenerating",
                (int)certStatus, (int)keyStatus);
            // Fall through and generate a fresh keypair.
        }

        Log(LOG_I, @"Generating Certificate... ");
        PCLIENT_KEYPAIR keyPair = LiGenerateClientKeyPair(NULL);
        if (keyPair == NULL || keyPair->clientCertPem == NULL || keyPair->clientKeyPem == NULL) {
            Log(LOG_E, @"Failed to generate client keypair");
            LiFreeClientKeyPair(keyPair);
            return;
        }

        NSData* certData = [NSData dataWithBytes:keyPair->clientCertPem length:strlen(keyPair->clientCertPem)];
        NSData* keyData = [NSData dataWithBytes:keyPair->clientKeyPem length:strlen(keyPair->clientKeyPem)];
        LiFreeClientKeyPair(keyPair);

        cert = certData;
        key = keyData;
        IssaLinkSavePem(cert, key);

        // Best effort: also store in Keychain when it is available.
        SecCertificateRef certRef = [CryptoManager createSecCertificateFromPem:certData];
        SecKeyRef keyRef = [CryptoManager createSecKeyFromPem:keyData];
        if (certRef != NULL && keyRef != NULL) {
            [KeychainManager writeClientCertificate:certRef privateKey:keyRef];
        }
        if (certRef != NULL) {
            CFRelease(certRef);
        }
        if (keyRef != NULL) {
            CFRelease(keyRef);
        }
        Log(LOG_I, @"Certificate created");
    }
}
'''


def fix_crypto(text):
    if "#include <openssl/pkcs12.h>" not in text:
        text = text.replace(
            "#include <openssl/pem.h>",
            "#include <openssl/pem.h>\n#include <openssl/pkcs12.h>",
            1,
        )
    # Insert helpers after the static cert/key declarations.
    anchor = "static NSData* cert = nil;"
    if anchor not in text:
        raise SystemExit("CryptoManager anchor not found")
    text = text.replace(anchor, anchor + "\n" + HELPERS, 1)
    text = replace_method(
        text, r"\+\s*\(SecIdentityRef\)\s*copyClientIdentity\s*\{",
        NEW_COPY_IDENTITY, "copyClientIdentity",
    )
    text = replace_method(
        text, r"\+\s*\(void\)\s*generateKeyPairUsingSSL\s*\{",
        NEW_GENERATE, "generateKeyPairUsingSSL",
    )
    return text


patch("Limelight/Crypto/CryptoManager.m", fix_crypto)
print("IssaLink pairing patch applied")
