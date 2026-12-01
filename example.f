00010  PROGRAM DEMO                                                     NOTE0001
00020  INTEGER I, SUM, A(10)                                            NOTE0002
00030  SUM = 0                                                          NOTE0003
00040  DO 00080 I = 1, 10                                               NOTE0004
00050  A(I) = I * I                                                     NOTE0005
00060  SUM = SUM + A(I) + I*I + I*I*I +                                 NOTE0006
      1I*I*I*I                                                          CONT0006
00070  WRITE(*,*) I, A(I), SUM                                          NOTE0007
00080  CONTINUE                                                         NOTE0008
00090  WRITE(*,*) 999, SUM                                              NOTE0009
00100  END                                                              NOTE0010
