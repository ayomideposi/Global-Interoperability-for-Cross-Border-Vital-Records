(define-constant ERR-UNAUTHORIZED u100)
(define-constant ERR-INVALID-SPOUSE u101)
(define-constant ERR-INVALID-DATE u102)
(define-constant ERR-INVALID-LOCATION u103)
(define-constant ERR-INVALID-AUTHORITY u104)
(define-constant ERR-CERTIFICATE-EXISTS u105)
(define-constant ERR-CERTIFICATE-NOT-FOUND u106)
(define-constant ERR-INVALID-HASH u107)
(define-constant ERR-ISSUANCE-FEE-REQUIRED u108)
(define-constant ERR-METADATA-TOO-LARGE u109)
(define-constant ERR-INVALID-LANGUAGE-CODE u110)
(define-constant ERR-STATUS-ACTIVE u111)
(define-constant ERR-STATUS-INACTIVE u112)

(define-data-var next-certificate-id uint u0)
(define-data-var issuance-fee uint u5000000)
(define-data-var authority-registry principal 'SP000000000000000000002Q6VF78)

(define-map certificates
  uint
  {
    spouse1: principal,
    spouse2: principal,
    wedding-date: uint,
    location: (string-ascii 120),
    authority: principal,
    certificate-hash: (buff 32),
    issued-at: uint,
    status: (string-ascii 10),
    metadata: (list 10 { lang: (string-ascii 5), title: (string-utf8 100), description: (string-utf8 500) })
  }
)

(define-map certificate-by-hash
  (buff 32)
  uint
)

(define-map certificate-by-spouses
  { spouse1: principal, spouse2: principal }
  uint
)

(define-read-only (get-certificate (id uint))
  (map-get? certificates id)
)

(define-read-only (get-certificate-by-hash (hash (buff 32)))
  (map-get? certificate-by-hash hash)
)

(define-read-only (get-certificate-by-spouses (spouse1 principal) (spouse2 principal))
  (map-get? certificate-by-spouses { spouse1: spouse1, spouse2: spouse2 })
)

(define-read-only (get-issuance-fee)
  (ok (var-get issuance-fee))
)

(define-read-only (is-certificate-active (id uint))
  (match (map-get? certificates id)
    cert (is-eq (get status cert) "active")
    false
  )
)

(define-private (validate-spouse (spouse principal))
  (if (and (not (is-eq spouse tx-sender)) (not (is-eq spouse 'SP000000000000000000002Q6VF78)))
    (ok true)
    (err ERR-INVALID-SPOUSE)
  )
)

(define-private (validate-date (date uint))
  (if (and (> date u0) (<= date block-height))
    (ok true)
    (err ERR-INVALID-DATE)
  )
)

(define-private (validate-location (loc (string-ascii 120)))
  (if (and (> (len loc) u0) (<= (len loc) u120))
    (ok true)
    (err ERR-INVALID-LOCATION)
  )
)

(define-private (validate-language-code (code (string-ascii 5)))
  (let ((valid-codes (list "en" "es" "fr" "de" "zh" "ja" "ar" "pt" "hi" "ru")))
    (if (is-some (index-of valid-codes code))
      (ok true)
      (err ERR-INVALID-LANGUAGE-CODE)
    )
  )
)

(define-private (validate-metadata-entry (entry { lang: (string-ascii 5), title: (string-utf8 100), description: (string-utf8 500) }))
  (begin
    (try! (validate-language-code (get lang entry)))
    (ok true)
  )
)

(define-private (generate-certificate-hash
  (spouse1 principal)
  (spouse2 principal)
  (wedding-date uint)
  (location (string-ascii 120))
  (authority principal)
)
  (sha256 (concat
    (concat (concat (concat spouse1 spouse2) (to-consensus-buff? wedding-date)) location)
    authority
  ))
)

(define-public (issue-marriage-certificate
  (spouse1 principal)
  (spouse2 principal)
  (wedding-date uint)
  (location (string-ascii 120))
  (metadata (list 10 { lang: (string-ascii 5), title: (string-utf8 100), description: (string-utf8 500) }))
)
  (let (
    (issuer tx-sender)
    (cert-id (var-get next-certificate-id))
    (sorted-spouses (if (principal< spouse1 spouse2) { s1: spouse1, s2: spouse2 } { s1: spouse2, s2: spouse1 }))
    (spouse-a (get s1 sorted-spouses))
    (spouse-b (get s2 sorted-spouses))
    (cert-hash (generate-certificate-hash spouse-a spouse-b wedding-date location issuer))
    (existing-by-hash (map-get? certificate-by-hash cert-hash))
    (existing-by-spouses (map-get? certificate-by-spouses { spouse1: spouse-a, spouse2: spouse-b }))
  )
    (asserts! (is-eq issuer (var-get authority-registry)) (err ERR-UNAUTHORIZED))
    (try! (validate-spouse spouse1))
    (try! (validate-spouse spouse2))
    (try! (validate-date wedding-date))
    (try! (validate-location location))
    (asserts! (is-none existing-by-hash) (err ERR-CERTIFICATE-EXISTS))
    (asserts! (is-none existing-by-spouses) (err ERR-CERTIFICATE-EXISTS))
    (asserts! (<= (len metadata) u10) (err ERR-METADATA-TOO-LARGE))
    (fold ok-true (map validate-metadata-entry metadata) (err ERR-INVALID-LANGUAGE-CODE))
    (try! (stx-transfer? (var-get issuance-fee) tx-sender (var-get authority-registry)))
    (map-set certificates cert-id
      {
        spouse1: spouse-a,
        spouse2: spouse-b,
        wedding-date: wedding-date,
        location: location,
        authority: issuer,
        certificate-hash: cert-hash,
        issued-at: block-height,
        status: "active",
        metadata: metadata
      }
    )
    (map-set certificate-by-hash cert-hash cert-id)
    (map-set certificate-by-spouses { spouse1: spouse-a, spouse2: spouse-b } cert-id)
    (var-set next-certificate-id (+ cert-id u1))
    (print { event: "certificate-issued", id: cert-id, hash: cert-hash })
    (ok cert-id)
  )
)

(define-public (revoke-certificate (cert-id uint))
  (let ((cert (unwrap! (map-get? certificates cert-id) (err ERR-CERTIFICATE-NOT-FOUND))))
    (asserts! (is-eq (get authority cert) tx-sender) (err ERR-UNAUTHORIZED))
    (asserts! (is-eq (get status cert) "active") (err ERR-STATUS-ACTIVE))
    (map-set certificates cert-id (merge cert { status: "revoked" }))
    (print { event: "certificate-revoked", id: cert-id })
    (ok true)
  )
)

(define-public (amend-certificate
  (cert-id uint)
  (new-location (string-ascii 120))
  (new-metadata (list 10 { lang: (string-ascii 5), title: (string-utf8 100), description: (string-utf8 500) }))
)
  (let ((cert (unwrap! (map-get? certificates cert-id) (err ERR-CERTIFICATE-NOT-FOUND))))
    (asserts! (is-eq (get authority cert) tx-sender) (err ERR-UNAUTHORIZED))
    (asserts! (is-eq (get status cert) "active") (err ERR-STATUS-ACTIVE))
    (try! (validate-location new-location))
    (asserts! (<= (len new-metadata) u10) (err ERR-METADATA-TOO-LARGE))
    (fold ok-true (map validate-metadata-entry new-metadata) (err ERR-INVALID-LANGUAGE-CODE))
    (map-set certificates cert-id
      (merge cert
        {
          location: new-location,
          metadata: new-metadata
        }
      )
    )
    (print { event: "certificate-amended", id: cert-id })
    (ok true)
  )
)

(define-public (set-issuance-fee (new-fee uint))
  (begin
    (asserts! (is-eq tx-sender (var-get authority-registry)) (err ERR-UNAUTHORIZED))
    (var-set issuance-fee new-fee)
    (ok true)
  )
)

(define-public (set-authority-registry (new-auth principal))
  (begin
    (asserts! (is-eq tx-sender (var-get authority-registry)) (err ERR-UNAUTHORIZED))
    (var-set authority-registry new-auth)
    (ok true)
  )
)