;; VerificationEngine.clar

(define-constant ERR-CERTIFICATE-NOT-FOUND u300)
(define-constant ERR-CERTIFICATE-INACTIVE u301)
(define-constant ERR-AUTHORITY-INACTIVE u302)
(define-constant ERR-HASH-MISMATCH u303)
(define-constant ERR-INVALID-SPOUSES u304)
(define-constant ERR-VERIFICATION-FEE-REQUIRED u305)
(define-constant ERR-INVALID-METADATA-LANG u306)

(define-data-var verification-fee uint u2000000)
(define-data-var certificate-contract principal (as-contract tx-sender))
(define-data-var authority-contract principal (as-contract tx-sender))

(define-map verification-records
  uint
  {
    certificate-id: uint,
    verifier: principal,
    verified-at: uint,
    status: (string-ascii 10),
    metadata-lang: (string-ascii 5),
    fee-paid: uint
  }
)

(define-map verification-by-hash
  (buff 32)
  (list 50 uint)
)

(define-read-only (get-verification-fee)
  (ok (var-get verification-fee))
)

(define-read-only (get-verification-record (record-id uint))
  (map-get? verification-records record-id)
)

(define-read-only (get-verifications-by-hash (cert-hash (buff 32)))
  (map-get? verification-by-hash cert-hash)
)

(define-read-only (is-certificate-verified (cert-id uint))
  (is-some (map-get? verification-records cert-id))
)

(define-private (call-certificate-contract (function-name (string-ascii 50)) (args (list 10 (buff 128))))
  (contract-call? (var-get certificate-contract) function-name args)
)

(define-private (call-authority-contract (function-name (string-ascii 50)) (args (list 10 (buff 128))))
  (contract-call? (var-get authority-contract) function-name args)
)

(define-private (validate-metadata-lang (lang (string-ascii 5)))
  (let ((valid-langs (list "en" "es" "fr" "de" "zh" "ja" "ar" "pt" "hi" "ru")))
    (if (is-some (index-of valid-langs lang))
      (ok true)
      (err ERR-INVALID-METADATA-LANG)
    )
  )
)

(define-public (verify-by-id
  (certificate-id uint)
  (preferred-lang (string-ascii 5))
)
  (let (
    (verifier tx-sender)
    (record-id (fold + (list u0) (list))) ;; placeholder for unique ID
    (cert-data (unwrap! (contract-call? (var-get certificate-contract) get-certificate certificate-id) (err ERR-CERTIFICATE-NOT-FOUND)))
    (authority-id (unwrap! (contract-call? (var-get authority-contract) get-authority-by-issuer (get authority cert-data)) (err ERR-AUTHORITY-INACTIVE)))
    (authority (unwrap! (contract-call? (var-get authority-contract) get-authority authority-id) (err ERR-AUTHORITY-INACTIVE)))
  )
    (asserts! (is-eq (get status cert-data) "active") (err ERR-CERTIFICATE-INACTIVE))
    (asserts! (is-eq (get status authority) "active") (err ERR-AUTHORITY-INACTIVE))
    (try! (validate-metadata-lang preferred-lang))
    (try! (stx-transfer? (var-get verification-fee) tx-sender (var-get authority-contract)))
    (let ((new-record-id (+ (len (default-to (list) (map-get? verification-by-hash (get certificate-hash cert-data)))) u1)))
      (map-set verification-records new-record-id
        {
          certificate-id: certificate-id,
          verifier: verifier,
          verified-at: block-height,
          status: "verified",
          metadata-lang: preferred-lang,
          fee-paid: (var-get verification-fee)
        }
      )
      (map-set verification-by-hash
        (get certificate-hash cert-data)
        (unwrap! (as-max-len? (append (default-to (list) (map-get? verification-by-hash (get certificate-hash cert-data))) new-record-id) u50) (err u999))
      )
      (print { event: "verification-success", cert-id: certificate-id, record-id: new-record-id })
      (ok {
        certificate: cert-data,
        authority: authority,
        verified-at: block-height,
        record-id: new-record-id
      })
    )
  )
)

(define-public (verify-by-hash
  (cert-hash (buff 32))
  (spouse1 principal)
  (spouse2 principal)
  (preferred-lang (string-ascii 5))
)
  (let (
    (verifier tx-sender)
    (cert-id (unwrap! (contract-call? (var-get certificate-contract) get-certificate-by-hash cert-hash) (err ERR-CERTIFICATE-NOT-FOUND)))
    (cert-data (unwrap! (contract-call? (var-get certificate-contract) get-certificate cert-id) (err ERR-CERTIFICATE-NOT-FOUND)))
    (sorted-spouses (if (principal< spouse1 spouse2) { s1: spouse1, s2: spouse2 } { s1: spouse2, s2: spouse1 }))
  )
    (asserts! (is-eq (get certificate-hash cert-data) cert-hash) (err ERR-HASH-MISMATCH))
    (asserts! (and (is-eq (get spouse1 cert-data) (get s1 sorted-spouses)) (is-eq (get spouse2 cert-data) (get s2 sorted-spouses))) (err ERR-INVALID-SPOUSES))
    (try! (verify-by-id cert-id preferred-lang))
  )
)

(define-public (verify-by-spouses
  (spouse1 principal)
  (spouse2 principal)
  (preferred-lang (string-ascii 5))
)
  (let (
    (sorted (if (principal< spouse1 spouse2) { s1: spouse1, s2: spouse2 } { s1: spouse2, s2: spouse1 }))
    (cert-id (unwrap! (contract-call? (var-get certificate-contract) get-certificate-by-spouses (get s1 sorted) (get s2 sorted)) (err ERR-CERTIFICATE-NOT-FOUND)))
  )
    (try! (verify-by-id cert-id preferred-lang))
  )
)

(define-public (set-verification-fee (new-fee uint))
  (begin
    (asserts! (is-eq tx-sender (var-get authority-contract)) (err u100))
    (var-set verification-fee new-fee)
    (ok true)
  )
)

(define-public (set-certificate-contract (new-contract principal))
  (begin
    (asserts! (is-eq tx-sender (var-get authority-contract)) (err u100))
    (var-set certificate-contract new-contract)
    (ok true)
  )
)

(define-public (set-authority-contract (new-contract principal))
  (begin
    (asserts! (is-eq tx-sender (var-get authority-contract)) (err u100))
    (var-set authority-contract new-contract)
    (ok true)
  )
)